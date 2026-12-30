import assert from 'node:assert/strict';
import { requestFtShare } from '../etf/src/server/provider-request.js';
import { basis, basisSource, validDate, validate } from '../../scripts/lib/market-snapshot-schema.mjs';
import { validateBasisDisplay } from '../../scripts/lib/basis-display.mjs';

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

export async function getDepth(key, from, end, fetcher = fetch) {
  const params = new URLSearchParams({start_date:from.replaceAll('-',''), end_date:end.replaceAll('-','')});
  const result = await requestFtShare(endpoint + '?' + params, key, {}, 30000, fetcher, {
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
  return result.data;
}

export function daySnapshot(view, index) {
  const series = {};
  let date;
  for (const [prefix, code] of Object.entries(basis)) {
    const [day,indexClose,annualizedPct,spreadPoints,changePp] = view.series[code].daily.at(index);
    if (date !== undefined) assert.equal(day,date);
    date = day;
    series[prefix] = {indexClose,annualizedPct,spreadPoints,changePp};
  }
  const data = {schema:1, source:basisSource, date, series};
  validate('basis', JSON.stringify(data,null,2));
  return data;
}
