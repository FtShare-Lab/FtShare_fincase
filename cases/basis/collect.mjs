import assert from 'node:assert/strict';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadAPIKey } from '../etf/scripts/lib/key.mjs';
import { requestFtShare } from '../etf/src/server/provider-request.js';
import { basis, basisSource, validDate, validate } from '../../scripts/lib/market-snapshot-schema.mjs';
import { validateBasisDisplay } from '../../scripts/lib/basis-display.mjs';

const start = '2026-10-30';
const endpoint = '/api/v1/market/data/index-fut/depth';
const iso = value => String(value).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');

export function project(futures, indexRows) {
  const days = new Set();
  const spots = new Map();
  for (const row of indexRows) {
    const day = iso(row.trade_date);
    assert(validDate(day));
    const key = day + '/' + Number(row.symbol_id);
    assert(!spots.has(key), 'Duplicate index quote');
    spots.set(key, row.price_full);
    if (Object.values(basis).includes(String(row.symbol_id).padStart(6, '0') + '.SH')) days.add(day);
  }

  const leaders = new Map();
  const latest = new Map();
  for (const row of futures) {
    const day = iso(row.trade_date);
    assert(validDate(day) && Object.hasOwn(basis, row.code_prefix));
    const key = day + '/' + row.code_prefix;
    const contract = Number(row.delivery_code);
    assert(Number.isInteger(contract) && contract > 0);
    assert(typeof row.timestamp === 'string' && row.timestamp.startsWith(day + ' '), 'Invalid quote time');
    const slot = key + '/' + contract;
    const prior = latest.get(slot);
    if (prior?.timestamp === row.timestamp) assert.deepEqual(prior, row, 'Conflicting simultaneous quotes');
    if (!prior || prior.timestamp < row.timestamp) latest.set(slot, row);
    days.add(day);
  }
  for (const row of latest.values()) {
    const key = iso(row.trade_date) + '/' + row.code_prefix;
    const contract = Number(row.delivery_code);
    if (!(Number.isFinite(row.volume) && row.volume > 0)) continue;
    const previous = leaders.get(key);
    if (!previous || row.volume > previous.volume ||
        (row.volume === previous.volume && contract < Number(previous.delivery_code))) leaders.set(key, row);
  }
  const dates = [...days].sort();
  const series = {};
  for (const [prefix, code] of Object.entries(basis)) {
    const daily = [];
    const months = new Map();
    for (const day of dates) {
      const row = leaders.get(day + '/' + prefix);
      const spot = spots.get(day + '/' + parseInt(code, 10)) ?? null;
      const annual = row?.basis_ann_pct ?? null;
      const spread = row?.basis ?? null;
      if (row) {
        assert(Number.isFinite(spot) && Number.isFinite(row.price) && Number.isFinite(spread) &&
          Number.isFinite(row.index_price) && Math.abs(row.index_price - spot) < 0.00001 && Math.abs(row.price - spot - spread) < 0.00001,
          'Contract and index prices disagree: ' + day + ' ' + prefix);
      }
      const previous = daily.at(-2)?.[2];
      const change = Number.isFinite(annual) && Number.isFinite(previous) ? annual - previous : null;
      const point = [day, spot, annual, spread, change];
      daily.push(point);
      months.set(day.slice(0, 7), point);
    }
    const coverage = daily.find(row => Number.isFinite(row[2]))?.[0];
    series[code] = {coverage, daily:daily.slice(-252), monthly:[...months.values()]};
  }
  return validateBasisDisplay({source:basisSource, date:dates.at(-1), series});
}

// Both inputs contain only the chart projection. Keep the historical values as published.
export function withHistory(current, archive) {
  const series = {};
  assert(validDate(archive.date) && archive.date >= start, 'Historical projection must cover the cutover');
  for (const code of Object.values(basis)) {
    const old = archive.series[code];
    const next = current.series[code];
    assert(old && validDate(old.coverage) && old.coverage < start, 'Missing historical coverage for ' + code);
    const priorDays = old.daily.filter(row => row[0] < start);
    const priorMonths = old.monthly.filter(row => row[0].slice(0,7) < start.slice(0,7));
    assert(priorMonths.length && next.monthly[0][0].slice(0,7) === start.slice(0,7),
      'Missing monthly history or first month of FtShare depth data');
    series[code] = {
      coverage: old.coverage,
      daily: [...priorDays, ...next.daily].slice(-252),
      monthly: [...priorMonths, ...next.monthly]
    };
  }
  return validateBasisDisplay({...current, series});
}

async function collect(mode, output, through) {
  assert(['daily','projection'].includes(mode) && output && validDate(through) && through >= start,
    'Usage: node cases/basis/collect.mjs projection|daily OUTPUT [YYYY-MM-DD]');
  const secret = await loadAPIKey();
  const key = secret.startsWith('{') ? JSON.parse(secret).api_key : secret;
  assert(typeof key === 'string' && key.trim(), 'Set FTSHARE_API_KEY or FTSHARE_API_KEY_FILE');
  const futures = [], indices = [];
  for (let year = 2026; year <= Number(through.slice(0,4)); year++) {
    const from = year === 2026 ? start : year + '-01-01';
    const end = year === Number(through.slice(0,4)) ? through : year + '-12-31';
    const params = new URLSearchParams({start_date:from.replaceAll('-',''), end_date:end.replaceAll('-','')});
    const result = await requestFtShare(endpoint + '?' + params, key, {}, 30000, fetch, {
      read: async response => {
        assert(response.ok, 'FtShare HTTP ' + response.status);
        return response.json();
      }
    });
    assert(result.code === 200 && Array.isArray(result.data?.futures) && Array.isArray(result.data.index) &&
      result.data.count === result.data.futures.length, 'Invalid FtShare depth response');
    for (const rows of [result.data.futures,result.data.index]) {
      assert(rows.every(row => iso(row.trade_date) >= from && iso(row.trade_date) <= end), 'Quote outside requested range');
    }
    futures.push(...result.data.futures);
    indices.push(...result.data.index);
  }
  const view = project(futures, indices);
  let data;
  if (mode === 'projection') {
    assert(process.env.FTSHARE_BASIS_HISTORY, 'Set FTSHARE_BASIS_HISTORY to the accepted historical chart projection');
    data = withHistory(view, JSON.parse(await readFile(process.env.FTSHARE_BASIS_HISTORY, 'utf8')));
  }
  if (mode === 'daily') {
    assert.equal(view.date, through, 'No snapshot for the requested trading day');
    const series = {};
    for (const [prefix, code] of Object.entries(basis)) {
      const [,indexClose,annualizedPct,spreadPoints,changePp] = view.series[code].daily.at(-1);
      series[prefix] = {indexClose,annualizedPct,spreadPoints,changePp};
    }
    data = {schema:1, source:basisSource, date:view.date, series};
    validate('basis', JSON.stringify(data,null,2));
  }
  const dest = resolve(output);
  const temp = await mkdtemp(join(dirname(dest), '.basis-'));
  try {
    await writeFile(join(temp,'output'), JSON.stringify(data,null,2) + '\n', {mode:0o600});
    await rename(join(temp,'output'), dest);
  } finally {
    await rm(temp,{recursive:true,force:true});
  }
  console.log('FtShare basis through ' + view.date + ' · ' + futures.length + ' contract quotes');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const today = new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  await collect(process.argv[2],process.argv[3],process.argv[4] ?? today);
}
