import { requestFtShare, retryDelay } from '../../etf/src/server/provider-request.js';
import {V1, V2, V4, funds, sector, member, minuteLive, minuteHistory} from './model.mjs';

const endpoints = new Set([funds, sector, member, minuteLive, minuteHistory,
  V1+'time/trading-calendar', V1+'eastmoney-concept-boards', V1+'eastmoney-dapan-flow',
  V1+'daec/stocks', V1+'stk-limit', V4+'stock-realtime-minute-kline', V4+'index-realtime-minute-kline',
  V2+'stock_minutes/batch', V2+'index_minutes/batch']);

function units(value, places) {
  // The API supplies decimal yuan (or hundreds of millions of yuan for official totals).
  const parts = /^(-?)(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!parts) throw Error('Invalid monetary value');
  const shift = places + Number(parts[4] || 0) - (parts[3]?.length || 0);
  const digits = parts[2] + (parts[3] || '');
  if (Math.abs(shift) > 30) throw Error('Invalid monetary scale');
  const n = Number(parts[1] + (shift >= 0 ? digits+'0'.repeat(shift) : digits.slice(0, Math.max(0,digits.length+shift)) || '0'));
  if (!Number.isSafeInteger(n)) throw Error('Monetary value outside display precision');
  return n;
}
export async function readFtShare(key, path, params, fetcher = fetch) {
  if (!key || !endpoints.has(path)) throw Error('FtShare connection unavailable');
  const query = new URLSearchParams();
  for (const [k,v] of Object.entries(params)) if (v != null) query.set(k,String(v));
  return requestFtShare(path + (query.size ? '?' + query : ''), key, {}, 14000, fetcher, {
    read: response => decodeFtShare(response, path, params)
  });
}

async function decodeFtShare(r, path, params) {
  if (!r.ok) {
    const e=Error('FtShare '+path.split('/').pop()+' HTTP '+r.status);
    if (r.status===429) {
      const header=r.headers.get('retry-after');
      e.retryMs = Math.max(60000, retryDelay(header) || 0);
    }
    throw e;
  }
  const {data}=await r.json();
  if (!data) throw Error('FtShare response has no data');
  if (path.endsWith('trading-calendar')) return data.trade_dates.map(String);
  if (path.endsWith('concept-boards')) return data.map(b=>[b.code,b.name]);
  if (path.endsWith('dapan-flow')) return data.records;
  if (path===minuteLive||path===minuteHistory)
    return data.filter(r=>r.board_code===params.board_code && r.net_inflow_main!=null)
      .map(r=>[Number(r.ts_millis),units(r.net_inflow_main,2),Number(r.matched_count)]);
  if (path.includes('/batch')||path.endsWith('-minute-kline'))
    return data.map(r=>[r.symbol,r.items.filter(x=>x.close!=null).map(x=>[Number(x.ts_millis),Number(x.close),Number(x.volume)||0])]);
  const raw=data.records??data.items;
  if (!Array.isArray(raw)) throw Error('Invalid paginated response');
  let rows,ms=0;
  if (path===funds) {
    const times=new Set(raw.map(r=>Math.floor(Number(r.ts_nanos)/1e6)));
    if (times.size>1) throw Error('Mixed stock timestamps');
    ms=times.values().next().value??0;
    rows=raw.filter(r=>/\.(SH|SZ)$/.test(r.symbol)).map(r=>[r.symbol.split('.')[0],units(r.net_inflow_main,2)]);
  } else if (path===sector) {
    rows=raw.filter(r=>r.main_net!=null).map(r=>[r.board_code,r.board_name,r.board_type,Number(r.board_level)||0,units(r.main_net,10),String(r.trade_date)]);
  } else if (path===member) {
    rows=raw.filter(r=>r.board_code===params.board_code).map(r=>[r.stock_code,r.stock_name]);
  } else if (path.endsWith('/daec/stocks')) {
    rows=raw.filter(r=>Number(r.close)>0&&Number(r.prev_close)>0&&Number(r.volume)>0)
      .map(r=>[r.symbol.split('.')[0],r.name,Number(r.ts_millis),Number(r.close),Number(r.prev_close)]);
  } else {
    rows=raw.map(r=>[r.symbol ?? r.ts_code, Number(r.pre_close)])
      .filter(([symbol,price])=>/^\d{6}\.(?:SH|SZ|BJ)$/.test(symbol) && Number.isFinite(price) && price>0);
  }
  const total=Number(data.total??data.total_items??raw.length);
  const pages=Number(data.pages??data.total_pages??Math.ceil(total/(Number(params.page_size)||1)));
  return {rows,pages,total,ms};
}
