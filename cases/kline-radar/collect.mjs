import assert from 'node:assert/strict';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {requestFtShare} from '../etf/src/server/provider-request.js';
import {createFTShare} from '../etf/src/server/ftshare.js';
import {chinaDate, chinaTime, dateInt} from '../etf/src/server/model.js';
import {requestPacer} from '../etf/scripts/lib/request-pacer.mjs';
import publicText from '../../scripts/lib/public-text.cjs';

const route = '/api/v3/market/data/kline-pattern-annotations';
const fields = 'date stock_code stock_name start_time end_time pattern direction status confidence current_phase rationale image_hash'.split(' ');
const codePattern = /^\d{6}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const store = fileURLToPath(new URL('../../.local/kline-radar/display/', import.meta.url));

export function project(records, date) {
  const rows = records.map(r => {
    assert(r.date === date && typeof r.stock_code === 'string' && codePattern.test(r.stock_code));
    for (const name of fields) {
      if (name !== 'confidence' && r[name] != null) assert.equal(typeof r[name], 'string');
    }
    assert(r.stock_name && r.pattern && r.start_time && r.start_time <= r.end_time && r.end_time.slice(0,10) <= date);
    assert(['bullish','bearish'].includes(r.direction));
    assert(['confirmed','candidate','failed','forming'].includes(r.status));
    assert(Number.isFinite(r.confidence) && r.confidence >= 0 && r.confidence <= 1);
    assert(!r.image_hash || hashPattern.test(r.image_hash));
    return Object.fromEntries(fields.map(name => [name, r[name]]));
  });
  const text = JSON.stringify(rows);
  publicText.checkPublicText(text, 'radar');
  assert(!/https?:\/\/|(?:ftshare_sk_|ghp_|github_pat_)[\w-]{16,}/i.test(text), 'Unexpected external reference');
  return rows;
}

export function candles(data, symbol, date) {
  const rows = data.map(r => {
    const start = Number(r.ts_millis_open), end = Number(r.ts_millis);
    const fields = [r.open,r.high,r.low,r.close,r.volume];
    assert(fields.every(v => v != null && v !== '' && Number.isFinite(Number(v))));
    const [o,h,l,c,v] = fields.map(Number);
    assert(r.symbol === symbol && end-start === 900000 && chinaDate(end) <= date);
    assert(h >= Math.max(o,c) && l <= Math.min(o,c) && l > 0 && v >= 0);
    return {t:chinaDate(start)+' '+chinaTime(start), end:chinaTime(end), o,h,l,c,v};
  }).sort((a,b) => a.t.localeCompare(b.t));
  assert.equal(new Set(rows.map(r => r.t)).size, rows.length);
  return rows.at(-1)?.t.startsWith(date) && rows.at(-1).end === '15:00' ? rows.slice(-160) : [];
}

async function save(path, data) {
  const tmp = path+'.'+randomUUID()+'.tmp';
  await writeFile(tmp, data, {mode:0o600});
  await rename(tmp, path);
}

export async function collect(date, selection, {key, directory=store, fetcher=fetch, intervalMs=1000}) {
  assert(/^\d{4}-\d\d-\d\d$/.test(date) && new Date(date).toISOString().slice(0,10) === date && date <= chinaDate(), 'Invalid trading date');
  const all = selection.length === 1 && selection[0] === '--all';
  assert(all || (selection.length && selection.every(code => codePattern.test(code))), 'Specify stock codes or --all');
  assert(key, 'Missing FTSHARE_API_KEY');
  const pace = requestPacer({intervalMs});
  const send = (...args) => pace.run(() => fetcher(...args));
  const gateway = createFTShare(key, send);
  async function get(path) {
    const res = await requestFtShare(path, key, {}, 22000, send);
    if (!res.ok) throw Error('FtShare HTTP '+res.status);
    return res;
  }
  await mkdir(directory, {recursive:true,mode:0o700});
  const output = join(directory, date+'.json');
  // A completed date is immutable. Collect extra chart coverage without requesting its list again.
  const prior = await readFile(output,'utf8').then(JSON.parse).catch(e => {
    if (e.code !== 'ENOENT') throw e;
  });
  let rows;
  if (prior) rows = project(prior.rows, date);
  else {
    const {data} = await (await get(route+'?date='+dateInt(date)+'&page=1&page_size=4000')).json();
    assert(data.records.length > 0 && data.records.length === Number(data.total) && Number(data.pages) === 1 && Number(data.pageNum) === 1, 'Empty or incomplete snapshot');
    rows = project(data.records, date);
  }
  const want = rows.filter(r => all || selection.includes(r.stock_code));
  const bars = prior?.bars ?? {};
  for (const code of new Set(want.map(r => r.stock_code))) {
    if (bars[code]?.length) continue;
    const symbol = code+(/^6/.test(code)?'.SH':/^[489]/.test(code)?'.BJ':'.SZ');
    const {data} = await gateway.call('ft_v2_stock_minutes_batch', {
      symbols:[symbol],interval_value:15,adjust_kind:'none',limit:500,
      since_ts_millis:Date.parse(date+'T09:30:00+08:00')-29*86400000,
      until_ts_millis:Date.parse(date+'T15:00:00+08:00')
    });
    const result = candles(data, symbol, date);
    if (result.length) bars[code] = result;
  }
  const images = new Set(prior?.images ?? []);
  for (const hash of new Set(want.map(r => r.image_hash).filter(Boolean))) {
    if (images.has(hash)) continue;
    const path = join(directory,hash+'.png');
    const bytes = await readFile(path).catch(async e => {
      if (e.code !== 'ENOENT') throw e;
      const png = Buffer.from(await (await get(route+'/'+hash)).arrayBuffer());
      assert(png.length < 12000000 && png.subarray(0,8).toString('hex') === '89504e470d0a1a0a');
      await save(path,png);
      return png;
    });
    assert(bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a');
    images.add(hash);
  }
  await save(output, JSON.stringify({date,rows,bars,images:[...images]}));
  return {date,rows:rows.length,charts:Object.keys(bars).length,images:images.size};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [date,...codes] = process.argv.slice(2);
  try {
    console.log(await collect(date,codes,{key:process.env.FTSHARE_API_KEY?.trim()}));
  } catch {
    console.error('采集未完成，请核对交易日期、股票代码、访问权限和当日数据状态。');
    process.exitCode = 1;
  }
}
