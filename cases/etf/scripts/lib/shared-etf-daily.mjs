import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,rm,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {BASKET,chinaDate,split} from '../../src/server/model.js';

const source='ft_v2_etf_candlesticks_batch';
const checksum=body=>createHash('sha256').update(body).digest('hex');

export async function readEtfDailyArchive(path) {
  const {body,sha256}=JSON.parse(await readFile(path,'utf8'));
  assert.equal(checksum(body),sha256,'ETF 日线归档校验失败');
  const data=JSON.parse(body);
  assert.equal(data.source,source);
  assert.equal(data.adjust,'none');
  return data;
}

export async function refreshEtfDailyArchive(path,api,{from,through}) {
  let previous;
  try {
    previous=await readEtfDailyArchive(path);
  } catch(error) {
    if(error.code!=='ENOENT')throw error;
  }
  assert(!previous || previous.from===from,'ETF 日线归档起始日与配置不同');
  if(previous?.through>=through)return previous;

  const start=previous?.funds[BASKET[0]].at(-5)?.date??from;
  const funds=Object.fromEntries(BASKET.map(symbol=>[symbol,new Map(
    (previous?.funds[symbol]??[]).map(row=>[row.date,row])
  )]));
  for(let year=Number(start.slice(0,4));year<=Number(through.slice(0,4));year++){
    const first=year===Number(start.slice(0,4))?start:year+'-01-01';
    const last=year===Number(through.slice(0,4))?through:year+'-12-31';
    for(const symbols of split(BASKET,4)){
      const {data}=await api.call(source,{symbols,interval_unit:'Day',adjust_kind:'none',limit:400,
        since_ts_millis:Date.parse(first+'T00:00:00+08:00'),until_ts_millis:Date.parse(last+'T23:59:59+08:00')});
      const seen=new Set();
      for(const raw of data){
        const date=chinaDate(Number(raw.ts_millis));
        const key=raw.symbol+'/'+date;
        assert(symbols.includes(raw.symbol)&&date>=first&&date<=last&&!seen.has(key),key+' 日线归属异常');
        seen.add(key);
        const row={date};
        for(const field of ['open','high','low','close','volume','turnover']){
          assert(raw[field]!=null && String(raw[field]).trim()!=='',key+' 缺少 '+field);
          row[field]=Number(raw[field]);
          assert(Number.isFinite(row[field])&&row[field]>=0,key+' 字段无效 '+field);
        }
        assert(row.low>0&&row.low<=Math.min(row.open,row.close)&&row.high>=Math.max(row.open,row.close),key+' 价格范围异常');
        funds[raw.symbol].set(date,row);
      }
    }
  }
  // Keep the previous generation readable if the newest session is not ready.
  for(const symbol of BASKET)assert(funds[symbol].has(through),symbol+' 未到 '+through);
  const archive={source,adjust:'none',from,through,collectedAt:new Date().toISOString(),
    funds:Object.fromEntries(BASKET.map(symbol=>[symbol,[...funds[symbol].values()].sort((a,b)=>a.date.localeCompare(b.date))]))};
  const body=JSON.stringify(archive);
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  const tmp=path+'.'+randomUUID()+'.tmp';
  try {
    await writeFile(tmp,JSON.stringify({body,sha256:checksum(body)}),{mode:0o600,flag:'wx'});
    await rename(tmp,path);
  } finally {
    await rm(tmp,{force:true});
  }
  return archive;
}
