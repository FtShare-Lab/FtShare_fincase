import assert from 'node:assert/strict';
import {CAL,SHARE,NAV,INDEX,BAR,supported} from './shared-adapter.mjs';
const day=86400000,local=ms=>new Date(Number(ms)+28800000).toISOString(),iso=ms=>local(ms).slice(0,10);
const int=d=>Number(d.replaceAll('-','')),mid=d=>Date.parse(d+'T00:00:00+08:00');
function date(n){
 const s=String(n).replaceAll('-','');
 assert(/^\d{8}$/.test(s),'Invalid date');
 const d=s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6);
 assert(iso(mid(d))===d);return d;
}
const positive=v=>Number.isFinite(Number(v))&&Number(v)>0;
export class Pool {
 constructor(storage,api){this.storage=storage;this.api=api;this.tail=Promise.resolve()}
 read(...args){
  const p=this.tail.then(()=>this.load(...args));
  this.tail=p.then(()=>{},()=>{});return p;
 }
 // Only rows with both PCF checksum and matched FtShare pre-market NAV
 // from a verified dashboard publication can supplement a missing daily NAV.
 evidence(records,now=Date.now()){
  const rows=this.storage.get('pcf:v1')||{};
  for(const {symbol,d,next,row,digest} of records){
   assert(/^\d{6}\.(SH|SZ)$/.test(symbol)&&positive(row.unit_nav));
   const code=symbol.slice(0,6);
   assert.equal(row.trade_code,code+'.OF');
   assert.equal(row.source,'FtShare ft_v2_etf_pre_single + ft_v1_etf_pcf_etf_pcf_download');
   assert.equal(date(row.nav_date),d);
   assert(date(next)===next&&d<next&&next<=iso(now));
   assert.equal(row.filename,(symbol.endsWith('.SH')?'ssepcf_':'pcf_')+code+'_'+int(next)+'.xml');
   assert([digest,row.sha256].every(h=>/^[a-f0-9]{64}$/.test(h)));
   rows[symbol+':'+d]={row,next,digest,d};
  }
  for(const [k,v] of Object.entries(rows))if(v.d<iso(now-35*day))delete rows[k];
  this.storage.put('pcf:v1',rows);
  return records.length;
 }
 async load(board,name,a,now=Date.now()){
  assert(['div','etf','chips'].includes(board)&&supported(name,a));
  const candle=name===BAR||name===INDEX;
  const today=iso(now),from=candle?iso(a.since_ts_millis):date(a.start_date),to=candle?iso(a.until_ts_millis):date(a.end_date);
  assert(from<=to&&to<=today&&from>=iso(now-90*day),'Invalid shared window');
  const stats={board,name,upstream:0,reused:0,loaded:0,missing:0};
  let cal=this.storage.get(CAL);
  if(!cal||cal.today!==today||from<cal.from){
   const first=iso(Math.min(mid(from),now-35*day));
   const {data}=await this.api.call(CAL,{market:'cn',start_date:int(first),end_date:int(today)});
   stats.upstream++;
   const dates=(Array.isArray(data)?data[0]:data).trade_dates.map(date).sort();
   assert(dates.length>0&&dates[0]>=first&&dates.at(-1)<=today&&new Set(dates).size===dates.length,'Invalid calendar');
   cal={from:first,today,dates};this.storage.put(CAL,cal);
  }
  const dates=cal.dates.filter(d=>d>=from&&d<=to&&(!candle||d!==today||local(now).slice(11,16)>='15:15'));
  if(name===CAL){
   stats[stats.upstream?'loaded':'reused']=dates.length;
   return {data:{trade_dates:dates.map(int)},stats};
  }
  const symbols=name===BAR?a.symbols:[name===INDEX?a.symbol:a.etf_code];
  assert(symbols.length&&symbols.length<=20&&new Set(symbols).size===symbols.length);
  const series=new Map(),groups=new Map();
  for(const symbol of symbols){
   assert(/^\d{6}\.(SH|SZ)$/.test(symbol));
   const key=name+':cn:Day:none:'+symbol;
   const rows=this.storage.get(key)||{};
   series.set(symbol,{key,rows});
   let gap=[];
   const flush=()=>{
    if(!gap.length)return;
    const k=gap.join(',');
    if(!groups.has(k))groups.set(k,{days:gap,batch:[]});
    groups.get(k).batch.push(symbol);gap=[];
   };
   for(const d of dates){
    const prior=rows[d];
    // Recheck recent published values once per Beijing day for source revisions.
    if(prior&&(prior.asof===today||d<iso(now-10*day))){
     flush();stats.reused++;
    }else gap.push(d);
   }
   flush();
  }
  for(const {days,batch} of groups.values()){
   const start=days[0],end=days.at(-1);
   for(let i=0;i<batch.length;i+=4){
    const chunk=batch.slice(i,i+4);
    const q=candle?{...a,...(name===BAR?{symbols:chunk}:{}),limit:400,since_ts_millis:mid(start),until_ts_millis:mid(end)+day-1000}
      :{...a,start_date:int(start),end_date:int(end)};
    const data=candle?(await this.api.call(name,q)).data:await this.api.pages(name,q);
    stats.upstream++;assert(Array.isArray(data));
    const seen=new Map();
    for(const row of data){
     const symbol=name===BAR?row.symbol:chunk[0];
     assert(chunk.includes(symbol),'Unexpected symbol');
     if(!candle&&row.trade_code)assert.equal(row.trade_code.split('.')[0],symbol.slice(0,6));
     if(name===INDEX&&row.symbol)assert.equal(row.symbol,symbol);
     if(name===SHARE&&row.statistics_period!=='日')continue;
     const d=candle?iso(row.ts_millis):date(name===NAV?row.nav_date:row.trade_date);
     assert(days.includes(d),'Unexpected trade date '+d);
     if(!positive(name===SHARE?row.fund_share:name===NAV?row.unit_nav:row.close))continue;
     if(name===BAR)assert(['open','high','low','volume','turnover'].every(k=>row[k]!=null&&row[k]!==''&&Number.isFinite(+row[k])&&+row[k]>=0),'Incomplete ETF candle');
     const id=symbol+d;
     if(seen.has(id)){assert.deepEqual(seen.get(id),row,'Conflicting daily rows');continue}
     seen.set(id,row);
     series.get(symbol).rows[d]={asof:today,row,source:board};stats.loaded++;
    }
   }
  }
  const data=[];
  const evidence=name===NAV?(this.storage.get('pcf:v1')||{}):{};
  stats.verifiedFallback=0;
  for(const {key,rows} of series.values()){
   for(const d of dates){
    if(rows[d]&&(rows[d].asof===today||d<iso(now-10*day)))data.push(rows[d].row);
    else {
     const proof=evidence[a.etf_code+':'+d];
     if(proof&&proof.next===cal.dates[cal.dates.indexOf(d)+1]){
      data.push(proof.row);stats.verifiedFallback++;
     }else stats.missing++;
    }
   }
   if(stats.loaded){
    for(const d of Object.keys(rows))if(d<iso(now-90*day))delete rows[d];
    this.storage.put(key,rows);
   }
  }
  return {data,stats};
 }
}
