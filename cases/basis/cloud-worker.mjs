import assert from 'node:assert/strict';
import { getDepth, project, daySnapshot } from './depth.mjs';
import { validDate } from '../../scripts/lib/market-snapshot-schema.mjs';
import { instruments } from './site/instruments.mjs';

const dayMs = 86400000;
const shift = (day, days) => new Date(Date.parse(day) + days * dayMs).toISOString().slice(0,10);

export async function collectScheduled(time, env, fetcher = fetch) {
  const today = new Date(time + 8 * 3600000).toISOString().slice(0,10);
  const start = env.BASIS_START_DATE;
  assert(validDate(start), 'A verified first trading date is required');
  const row = await env.MARKET_PUBLICATIONS.prepare('SELECT MAX(date) AS latest FROM basis_cloud_daily').first();
  const latest = row?.latest;
  if (today < start || (latest && latest >= today)) return {added:0, latest};
  // Include prior trading days for the two-session change. Catch up long gaps in bounded batches.
  const cursor = latest || start;
  const end = [today,shift(cursor,60)].sort()[0];
  const data = await getDepth(env.FTSHARE_API_KEY, shift(cursor,-35), end, fetcher);
  if (!data.futures.length) return {added:0, latest};
  const view = project(data.futures,data.index);
  const closing = new Map();
  for (const quote of data.futures) {
    if (!(quote.volume > 0)) continue;
    const day = String(quote.trade_date);
    if (!closing.has(day)) closing.set(day,new Map());
    const key = quote.code_prefix + '/' + quote.delivery_code;
    const contracts = closing.get(day);
    if (!contracts.has(key) || contracts.get(key) < quote.timestamp) contracts.set(key,quote.timestamp);
  }
  const days = view.series[Object.keys(instruments)[0]].daily;
  const inserts = [];
  for (const [index,[date]] of days.entries()) {
    if (date < start || (latest && date <= latest)) continue;
    // A partial trading date stays pending until every contract family has a closing snapshot.
    const contracts = closing.get(date.replaceAll('-',''));
    if (!contracts || [...contracts.values()].some(stamp=>stamp.slice(11,16) < '15:00')) break;
    if (Object.values(instruments).some(i=>![...contracts.keys()].some(k=>k.startsWith(i.contract+'/')))) break;
    const snapshot = daySnapshot(view,index);
    inserts.push(env.MARKET_PUBLICATIONS.prepare(
      'INSERT INTO basis_cloud_daily(date,body,collected_at) VALUES(?,?,?) ON CONFLICT(date) DO NOTHING'
    ).bind(date,JSON.stringify(snapshot),new Date(time).toISOString()));
  }
  if (!inserts.length) return {added:0,latest};
  const results = await env.MARKET_PUBLICATIONS.batch(inserts);
  const stored = await env.MARKET_PUBLICATIONS.prepare('SELECT MAX(date) AS latest FROM basis_cloud_daily').first();
  return {added:results.reduce((n,r)=>n+r.meta.changes,0),latest:stored.latest};
}

// Asia/Shanghai has a fixed UTC+8 offset. Check the closing projection at 16:10 local time.
export function nextBasisCheck(time, latest) {
  const local = new Date(time + 8 * 3600000);
  const date = local.toISOString().slice(0,10);
  const close = Date.parse(date + 'T16:10:00+08:00');
  const weekday = local.getUTCDay() % 6 !== 0;
  if (weekday && time < close) return close;
  if (weekday && latest !== date && local.getUTCHours() < 22) return time + 30 * 60000;
  let next = close + dayMs;
  while (new Date(next + 8 * 3600000).getUTCDay() % 6 === 0) next += dayMs;
  return next;
}

export class BasisClock {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
  }
  async fetch() {
    const next = await this.storage.getAlarm();
    const scheduled = next ?? (Date.now() + 10000);
    if (next === null) await this.storage.setAlarm(scheduled);
    return Response.json({next:new Date(scheduled).toISOString()});
  }
  async alarm() {
    const time = Date.now();
    // Arm a retry before the network operation so an interrupted invocation cannot stop the clock.
    await this.storage.setAlarm(time + 30 * 60000);
    const result = await collectScheduled(time, this.env);
    const next = nextBasisCheck(time,result.latest);
    await this.storage.setAlarm(next);
    console.log(JSON.stringify({event:'basis_daily',...result,next:new Date(next).toISOString()}));
  }
}
