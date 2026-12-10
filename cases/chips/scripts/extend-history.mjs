import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import engine from '../frontend/engine.js';
import {createFTShare} from '../../etf/src/server/ftshare.js';
import {loadAPIKey} from '../../etf/scripts/lib/key.mjs';
import {refreshEtfDailyArchive} from '../../etf/scripts/lib/shared-etf-daily.mjs';
import {collectOrderFlow} from './order-flow.mjs';

const defaultRoot = fileURLToPath(new URL('../.local/', import.meta.url));
const definitions = {
  'snapshot.json': ['ft_v2_etf_candlesticks_batch','none','Asia/Shanghai',['510300.SH','510050.SH','510500.SH','159915.SZ','588000.SH']],
  'a-example.json': ['ft_v2_stock_candlesticks_batch','none','Asia/Shanghai',['600519.SH','688981.SH']],
  'hk-example.json': ['ft_v2_hk_hk_candlesticks','none','Asia/Hong_Kong',['00700.HK']],
  'us-example.json': ['ft_v1_eastmoney_us_stock_daily_ohlc','forward','America/New_York',['NVDA']]
};
const iso = date => date.toISOString().slice(0,10);
const daysBefore = (date, n) => iso(new Date(+new Date(date)-n*86400000));

// This is an upper bound. The returned trading dates determine actual availability.
export function closedDateBound(zone, now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB',{
    timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'
  }).formatToParts(now).map(p=>[p.type,p.value]));
  let until = [parts.year,parts.month,parts.day].join('-');
  // Conservative full-session bound, including Hong Kong's closing auction.
  if (+parts.hour < 17) until = daysBefore(until,1);
  while ([0,6].includes(new Date(until).getUTCDay())) until = daysBefore(until,1);
  return until;
}
async function readBars(api, source, adjust, symbols, from, until) {
  const rows = Object.fromEntries(symbols.map(symbol=>[symbol,[]]));
  for(let cursor=from;cursor<=until;){
    const end=source===definitions['us-example.json'][0]?until:[until,daysBefore(cursor,-58)].sort()[0];
    let records;
    if(source===definitions['us-example.json'][0]){
      records=[];
      for(const symbol of symbols){
        // FtShare limits two-sided date ranges to three days. Page from the start
        // and retain only completed sessions through the local-market cutoff.
        const result=await api.pages(source,{stock_code:symbol,start_date:cursor},200);
        assert(result.every(r=>r.code===symbol && String(r.fqt)==='1' && String(r.klt)==='101'),symbol+' 美股标的或复权口径异常');
        records.push(...result.filter(r=>r.date<=end).map(r=>({...r,symbol})));
      }
    } else if(source===definitions['hk-example.json'][0]){
      const result=await api.call(source,{trade_code:symbols[0],interval_unit:'day',adjust_kind:adjust,
        since_date:cursor.replaceAll('-',''),until_date:end.replaceAll('-',''),limit:100});
      records=result.data.map(r=>({...r,symbol:symbols[0]}));
    } else {
      const result=await api.call(source,{symbols,interval_unit:'Day',adjust_kind:adjust,limit:100,
        since_ts_millis:Date.parse(cursor+'T00:00:00+08:00'),until_ts_millis:Date.parse(end+'T23:59:59+08:00')});
      records=result.data.map(r=>({...r,date:iso(new Date(Number(r.ts_millis)+28800000))}));
    }
    for(const row of records){
      assert(Object.hasOwn(rows,row.symbol) && row.date>=cursor && row.date<=end);
      rows[row.symbol].push(row);
    }
    cursor=daysBefore(end,-1);
  }
  for(const symbol of symbols){
    const {bars,skipped,duplicates}=engine.normalizeBars(rows[symbol]);
    assert.equal(skipped+duplicates,0,symbol+' 日线无效或重复');
    rows[symbol]=bars;
  }
  return rows;
}
async function storeSnapshot(directory,archive,file,data){
  const dst=path.join(directory,file);
  await fs.mkdir(archive,{recursive:true,mode:0o700});
  const hash=createHash('sha256').update(data).digest('hex');
  const archived=path.join(archive,file.slice(0,-5)+'-'+hash+'.json');
  await fs.writeFile(archived,data,{mode:0o600});
  assert.equal(createHash('sha256').update(await fs.readFile(archived)).digest('hex'),hash);
  const tmp=dst+'.'+process.pid+'.tmp';
  await fs.writeFile(tmp,data,{mode:0o600});
  await fs.rename(tmp,dst);
}
async function readSharedConfiguration(root){
  try{return JSON.parse(await fs.readFile(path.join(root,'shared-etf-daily.json'),'utf8'));}
  catch(error){if(error.code!=='ENOENT')throw error;return null;}
}
export async function extend(file, api, {root=defaultRoot, now=new Date(), through} = {}) {
  const directory=path.join(root,'preview','chips');
  const archive=path.join(root,'archive');
  await fs.mkdir(directory,{recursive:true,mode:0o700});
  if(file==='order-flow.json'){
    const result=await collectOrderFlow(directory, api);
    if(result)await storeSnapshot(directory,archive,file,JSON.stringify(result));
    return;
  }
  if(!Object.hasOwn(definitions,file)) throw Error('未知快照名');
  const [source,adjust,zone,symbols]=definitions[file];
  const until=through ?? closedDateBound(zone,now);
  const dst=path.join(directory,file);
  let old;
  try { old=JSON.parse(await fs.readFile(dst,'utf8')); }
  catch(error){ if(error.code!=='ENOENT')throw error; }
  const prior=old?.funds;
  const sharedConfig=file==='snapshot.json'?await readSharedConfiguration(root):null;
  if(sharedConfig){
    const shared=await refreshEtfDailyArchive(sharedConfig.path,api,{from:sharedConfig.from,through:until});
    const funds={};
    for(const symbol of symbols){
      const from=prior?.[symbol]?.[0].date ?? daysBefore(until,765).slice(0,7)+'-01';
      const projection=shared.funds[symbol].filter(row=>row.date>=from&&row.date<=until)
        .map(({turnover,...bar})=>bar);
      const dates=new Set(projection.map(bar=>bar.date));
      assert(projection.length>460 && (prior?.[symbol]??[]).every(bar=>dates.has(bar.date)),symbol+' 共享归档历史覆盖不足');
      funds[symbol]=projection;
    }
    if(JSON.stringify(prior)!==JSON.stringify(funds)){
      await storeSnapshot(directory,archive,file,JSON.stringify({source,adjust,collectedAt:shared.collectedAt,funds}));
    }
    console.log(file,'读取共享 ETF 日线归档',shared.through);
    return;
  }
  const tracked=Object.keys(prior??{});
  const complete=symbols.every(s=>prior?.[s]?.length);
  if(old){
    assert.equal(old.source,source);
    assert.equal(old.adjust,adjust);
    assert(tracked.every(s=>symbols.includes(s)),'快照中含有未配置的标的');
    if(complete && symbols.every(s=>prior[s].at(-1).date===until)){
      console.log(file,'已是最近完整日期',until);return;
    }
    for(const symbol of tracked)assert(prior[symbol].at(-1).date<=until,'现有快照较新，停止写入');
  }
  const historyStart=tracked.length?tracked.map(s=>prior[s][0].date).sort()[0]:daysBefore(until,765).slice(0,7)+'-01';
  let from=complete?symbols.map(s=>prior[s].at(-5)?.date??prior[s][0].date).sort()[0]:historyStart;
  let fresh=await readBars(api, source,adjust,symbols,from,until);
  const historyChanged=prior && tracked.some(s=>{
    const previous=new Map(prior[s].map(b=>[b.date,b]));
    return fresh[s].some(b=>previous.has(b.date) && JSON.stringify(previous.get(b.date))!==JSON.stringify(b));
  });
  if(historyChanged && from!==historyStart){
    from=historyStart;
    fresh=await readBars(api, source,adjust,symbols,from,until);
  }
  const funds={};
  for(const symbol of symbols){
    const previous=prior?.[symbol]??[];
    const reported=new Set(fresh[symbol].map(b=>b.date));
    assert(previous.every(b=>b.date<from || reported.has(b.date)),symbol+' 历史日期缺失，保留上一版');
    funds[symbol]=previous.filter(b=>b.date<from).concat(fresh[symbol]);
    assert(funds[symbol].length>460 && funds[symbol][0].date<=daysBefore(until,730),symbol+' 历史覆盖不足');
  }
  if(prior && JSON.stringify(funds)===JSON.stringify(prior)){console.log(file,'暂无新完整日线',funds[symbols[0]].at(-1).date);return;}
  const data=JSON.stringify({source,adjust,collectedAt:new Date().toISOString(),funds});
  await storeSnapshot(directory,archive,file,data);
  for(const s of symbols)console.log(s,funds[s].length,funds[s][0].date,funds[s].at(-1).date);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const key=await loadAPIKey();
  if(!key) throw Error('请配置 FTSHARE_API_KEY 或 FTSHARE_API_KEY_FILE');
  const api=createFTShare(key);
  const files=process.argv.slice(2);
  for(const file of files.length?files:[...Object.keys(definitions),'order-flow.json']){
    try{await extend(file, api);}
    catch(error){console.error(file,error.message);process.exitCode=1;}
  }
}
