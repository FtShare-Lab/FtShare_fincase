import {DurableObject, WorkerEntrypoint} from 'cloudflare:workers';
import {readFtShare} from './gateway.mjs';
import {projection} from './projection.mjs';
import {V1,V2,V4,sector,member,funds,minuteLive,minuteHistory,iso,beijing,today,shift,hm,stamp,indexAt,getMeta,choose,matchedTotals,leaders,align,rawTimes,eligible,sleep,mapLimit} from './model.mjs';

const NUM=Number.isFinite;
async function fingerprint(amounts){
 const codes=Object.keys(amounts).sort();
 const bytes=new TextEncoder().encode(JSON.stringify(codes.map(code=>[code,amounts[code]])));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}
export default class SectorScheduler extends WorkerEntrypoint {
 fetch(){return new Response(null,{status:404})}
 async scheduled(event){await this.env.STATE.getByName('sector-market').tick(event.scheduledTime)}
}

export class ScheduledCollection extends WorkerEntrypoint {
 async run(scheduledTime){await this.env.STATE.getByName('sector-market').tick(scheduledTime)}
}

export class CollectorStatus extends WorkerEntrypoint {
 // This entrypoint requires an account-internal service binding. It returns counters only.
 async status(){return this.env.STATE.getByName('sector-market').status()}
 async check(){await this.env.STATE.getByName('sector-market').tick();return this.status()}
}

export class SectorMarket extends DurableObject{
 constructor(ctx,env){
  super(ctx,env);this.env=env;this.ctx=ctx;this.db=ctx.storage.sql;
  this.db.exec('CREATE TABLE IF NOT EXISTS docs(s TEXT NOT NULL,k TEXT NOT NULL,v TEXT NOT NULL,PRIMARY KEY(s,k))');
  this.db.exec('CREATE TABLE IF NOT EXISTS jobs(d TEXT NOT NULL,kind TEXT NOT NULL,stage TEXT NOT NULL,due INTEGER NOT NULL,tries INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(d,kind))');
  this.nextRequest=0;
 }
 get(s,k){const a=this.db.exec('SELECT v FROM docs WHERE s=? AND k=?',s,k).toArray();return a.length?JSON.parse(a[0].v):null}
 put(s,k,v){this.db.exec('INSERT OR REPLACE INTO docs VALUES(?,?,?)',s,k,JSON.stringify(v));return v}
 entries(s){return this.db.exec('SELECT k,v FROM docs WHERE s=?',s).toArray().map(r=>[r.k,JSON.parse(r.v)])}
 async api(path,params={}){
  const start=Math.max(Date.now(),this.nextRequest);
  this.nextRequest=start+105;
  if(start>Date.now())await sleep(start-Date.now());
  return readFtShare(this.env.FTSHARE_API_KEY,path,params);
 }
 async pages(path,params={},size=500){
  const get=page=>this.api(path,{...params,page,page_size:size}),first=await get(1),pages=[first];
  if(first.pages>1)pages.push(...await mapLimit(Array.from({length:first.pages-1},(_,i)=>i+2),get));
  if(pages.some(p=>p.total!==first.total))throw Error('分页总数变更');
  return {rows:pages.flatMap(p=>p.rows),total:first.total,stamps:[...new Set(pages.map(p=>p.ms))]};
 }
 async trading(){
  const d=today(),known=this.get('calendar',d);if(known)return known;
  const dates=await this.api(V1+'time/trading-calendar',{market:'cn',start_date:shift(d,-30),end_date:d});
  if(!Array.isArray(dates)||!dates.length)throw Error('交易日历暂未返回');
  this.put('calendar',d,dates);return dates;
 }
 queue(d,kind,stage='catalog'){
  this.db.exec('INSERT OR IGNORE INTO jobs(d,kind,stage,due) VALUES(?,?,?,?)',d,kind,stage,Date.now());
 }
 async arm(){
  const j=this.db.exec('SELECT MIN(due) AS next FROM jobs').one().next;
  if(j!=null){const next=Math.max(Date.now()+100,j);const old=await this.ctx.storage.getAlarm();if(old==null||old>next+250)await this.ctx.storage.setAlarm(next)}
 }
 status(){
  const day=today(),snap=this.get('days',day),ref=this.get('ref',day);
  const jobs=this.db.exec('SELECT kind,stage,tries FROM jobs WHERE d=?',day).toArray();
  return {day,recentScheduled:this.get('sys','scheduled')??[],marketPoints:snap?.market?.points.length??0,replayPoints:snap?.boards.reduce((n,b)=>n+b.q.filter(q=>q.n>0).length,0)??0,asof:snap?.asof??null,boards:snap?.boards?.length??0,referenceReady:ref?.ready??false,
   references:ref?.cursor??0,totalReferences:ref?.pool?.length??0,jobs,lastError:this.get('errors',day)?.message??null};
 }
 async tick(scheduledTime){
  if(Number.isFinite(scheduledTime)){
   const recent=this.get('sys','scheduled')??[];
   if(Math.floor((recent.at(-1)??0)/60000)>=Math.floor(scheduledTime/60000))return;
   this.put('sys','scheduled',[...recent,scheduledTime].slice(-6));
  }
  const d=today(),trading=await this.trading();
  const meta={...getMeta(trading,d),todayStatus:trading.includes(d)?'open':'closed'};
  const target=this.env.PUBLISH_MODE==='live'?'sector:':'sector:trial:';
  const weekKey=target+'week';
  if(this.get('published',weekKey)!==JSON.stringify(meta)){
   await this.env.FTSHARE_CACHE.put(weekKey,JSON.stringify(meta),{expirationTtl:8*86400});
   this.put('published',weekKey,JSON.stringify(meta));
  }
  if(trading.includes(d)){
   const h=beijing().slice(11,16), saved=this.get('days',d);
   // Prepare membership before the first minute. A new worker can catch up through lunch.
   if(h>='08:30' && h<'09:30' && !this.get('ref',d)?.ready)this.queue(d,'live');
   if((h>='09:30'&&h<='11:30')||(h>'11:30'&&h<'13:00'&&(!saved||saved.last<120))||
      (h>='13:00'&&h<='15:02')||(h>='15:03'&&h<'15:30'&&(!saved||saved.last<240))||
      (h>='15:30'&&h<'16:05'&&(!saved||saved.last<241)))this.queue(d,'live');
   if(h>='16:05'&&h<'18:00'&&(!saved||saved.live))this.queue(d,'history');
   // A validated trial can be promoted while the exchange is on a break.
   if(saved?.boards?.length)await this.publish(saved);
  }
  await this.arm();
 }
 async retainEarlierObservations(snapshot){
  const d=snapshot.date;
  if(this.get('restored',d))return;
  // Only seed gaps in the same day's already published display. Current board selection,
  // capital flows and quote timestamps always come from this direct collection.
  const views=await Promise.all(['sector:day:','sector:standby:'].map(prefix=>this.env.FTSHARE_CACHE.get(prefix+d,'json')));
  const points=new Map(snapshot.market.points.map(p=>[p.m,p]));
  const audit=new Map(snapshot.map.map(row=>[row[0],row]));
  for(const view of views){
   const old=view?.data;
   if(old?.date!==d || !Array.isArray(old.boards))continue;
   for(const p of old.market?.points??[]){
    if(Number.isInteger(p.m)&&p.m>=0&&p.m<=snapshot.last&&Number.isSafeInteger(p.v)&&!points.has(p.m))points.set(p.m,p);
   }
   for(const row of old.map??[]){
    if(row[1]!=null && (!audit.has(row[0])||audit.get(row[0])[1]==null))audit.set(row[0],row);
   }
   const oldBoards=new Map(old.boards.map(b=>[b.code,b]));
   for(const b of snapshot.boards){
    const q=oldBoards.get(b.code)?.q??[];
    b.q=b.q.map((entry,i)=>entry?.n>0?entry:q[i]?.n>0?q[i]:entry);
    for(const entry of b.q)for(const [symbol] of [...(entry?.up??[]),...(entry?.down??[])])
     if(!snapshot.names[symbol] && old.names?.[symbol])snapshot.names[symbol]=old.names[symbol];
   }
  }
  snapshot.market.points=[...points.values()].sort((a,b)=>a.m-b.m);
  snapshot.map=[...audit.values()].sort((a,b)=>a[0].localeCompare(b[0]));
  this.put('market',d,snapshot.market.points);
  this.put('days',d,snapshot);
  this.put('restored',d,true);
 }
 async publish(snapshot){
  await this.retainEarlierObservations(snapshot);
  const target=this.env.PUBLISH_MODE==='live'?'sector:':'sector:trial:';
  const key=target+'day:'+snapshot.date;
  const mark=this.get('published',key);
  const replayCount=snapshot.boards.reduce((sum,b)=>sum+(b.q??[]).filter(q=>q?.n>0).length,0);
  const auditCount=(snapshot.map??[]).filter(r=>r[1]!=null).length;
  if(mark){
   if(mark.last>snapshot.last || (!mark.live && snapshot.live))return;
   if(mark.last===snapshot.last && (mark.live===snapshot.live || !mark.live)){
    if(replayCount<=(mark.replayCount??0) && auditCount<=(mark.auditCount??0))return;
    if(snapshot.live&&Date.now()-(mark.writtenAt??0)<300000)return;
   }
  }
  const data=projection(snapshot,snapshot.date);
  const i=Math.min(240,data.last);
  const coverage=data.boards.filter(b=>Number.isSafeInteger(b.v[i])).length;
  if(coverage<1 || coverage!==data.minuteCoverage || data.asof!==hm(data.last) ||
     new Set(data.boards.map(b=>b.code)).size!==data.boards.length || data.boards.length!==32)throw Error('Invalid sector snapshot coverage');
  const prior=(await this.env.FTSHARE_CACHE.get(key,'json'))?.data;
  if(prior?.date===data.date && (prior.last>data.last || prior.live===false && prior.last>=240 && data.live))return;
  if(prior?.date===data.date && !prior.live && !data.live && prior.last===data.last &&
     prior.boards.reduce((sum,b)=>sum+(b.q??[]).filter(q=>q?.n>0).length,0)>replayCount)return;
  const value={data,refreshing:false,error:[...(snapshot.warnings??[]),...(coverage<data.boards.length?['部分板块分钟数据暂缺']:[])].join('，')||null,today:data.date,source:'ftshare-cloud-direct'};
  await this.env.FTSHARE_CACHE.put(key,JSON.stringify(value),{expirationTtl:8*86400});
  this.put('published',key,{last:data.last,live:data.live,replayCount,auditCount,writtenAt:Date.now()});
  console.log('sector direct published',data.date,data.asof,coverage);
 }
 async alarm(){
  const pause=this.get('sys','pause')||0;
  const j=this.db.exec("SELECT * FROM jobs WHERE due<=? ORDER BY CASE kind WHEN 'live' THEN 0 WHEN 'history' THEN 1 WHEN 'audit' THEN 2 ELSE 3 END, d DESC LIMIT 1",Date.now()+100).toArray()[0];
  if(!j){await this.arm();return}
  if(pause>Date.now() && j.stage!=='publish'){await this.ctx.storage.setAlarm(pause);return}
  try{
   const next=await this.step(j);
   if(next)this.db.exec('UPDATE jobs SET stage=?,due=?,tries=0 WHERE d=? AND kind=?',next,Date.now()+125,j.d,j.kind);
   else this.db.exec('DELETE FROM jobs WHERE d=? AND kind=?',j.d,j.kind);
  }catch(e){
   if(e.retryMs)this.put('sys','pause',Date.now()+e.retryMs);
   const reason=String(e.message??e).slice(0,180);console.log('sector collection delayed',j.d,j.kind,j.stage,reason);
   this.put(['prices','audit'].includes(j.kind)?'ancillary-errors':'errors',j.d,{message:reason,at:Date.now()});
   this.db.exec('UPDATE jobs SET tries=tries+1,due=? WHERE d=? AND kind=?',Date.now()+Math.max(e.retryMs||0,Math.min(120000,5000*2**Math.min(j.tries,5))),j.d,j.kind);
  }
  await this.arm();
 }
 async table(d){
  const known=this.get('official',d);if(known)return known;
  const both=await Promise.all(['industry','concept'].map(board_type=>this.pages(sector,{trade_date:d,board_type})));
  const rows=both.flatMap(x=>x.rows).filter(r=>r[5]===d).map(r=>[r[0],r[1],r[2]==='industry'?'行业':'概念',r[3],r[4]]);
  if(!both[0].rows.length||!both[1].rows.length)return null;
  return this.put('official',d,{industryCount:both[0].rows.length,conceptCount:both[1].rows.length,pool:rows.filter(eligible),allCodes:rows.map(r=>r[0]),catalogDate:d});
 }
 async reference(d,history,trading){
  const key=history?d+'-h':d;
  let ref=this.get('ref',key);
  if(ref)return ref;
  const prev=trading.filter(t=>t<d).at(-1),table=await this.table(history?d:prev);
  if(!table)throw Error('东财日终板块目录尚未发布');
  let pool=table.pool.slice();
  if(!history){
   const concepts=await this.api(V1+'eastmoney-concept-boards');const seen=new Set(table.allCodes??pool.map(x=>x[0]));
   table.conceptCount+=concepts.filter(([code])=>!seen.has(code)).length;
   for(const [c,name] of concepts){const b=[c,name,'概念',0,null];if(!seen.has(c)&&eligible(b))pool.push(b)}
  }else{
   const cmp=(a,b)=>b[4]-a[4]||a[3]-b[3];
   const sorted=pool.sort(cmp);pool=[...sorted.filter(b=>b[4]>0).slice(0,55),...sorted.filter(b=>b[4]<0).reverse().slice(0,24)];
  }
  ref={...table,pool,cursor:0,ready:false};this.put('ref',key,ref);return ref;
 }
 inputs(d){return {bags:this.get('bags',d)??{},names:this.get('names',d)??{}}}
 async loadMembers(d,ref,key){
  const {bags,names}=this.inputs(d),chunk=ref.pool.slice(ref.cursor,ref.cursor+12);
  await mapLimit(chunk,async b=>{
   if(bags[b[0]])return;const a=await this.pages(member,{board_code:b[0],date:d});const items=new Set();
   for(const [s,n] of a.rows){items.add(s);names[s]=n}bags[b[0]]=[...items].sort();
  });
  ref.cursor+=chunk.length;ref.ready=ref.cursor>=ref.pool.length;
  this.put('bags',d,bags);this.put('names',d,names);this.put('ref',key,ref);
  return ref.ready;
 }
 async snapshot(params){
  const {rows,total,stamps}=await this.pages(funds,params);
  if(!total)return null;
  const amounts=Object.fromEntries(rows);
  if(stamps.length!==1||!stamps[0]||Object.keys(amounts).length!==total)throw Error('个股资金分页跨分钟，等待下一致快照');
  return {ms:stamps[0],amounts,n:total,v:rows.reduce((s,r)=>s+r[1],0)};
 }
 async curves(d,picked,cursor,live,cutoff){
  const scope=(live?'live:':'hist:')+d;
  await mapLimit(picked.slice(cursor,cursor+10),async b=>{
   let item=this.get(scope,b[0]);
   if(!live&&item?.done)return;
   item??={v:Array(241).fill(null),settled:null,matched:0,ms:0};
   const start=stamp(d,'09:30');
   const params={board_code:b[0],mode:'cumulative',since_ts_millis:live&&item.ms?Math.min(cutoff,Math.max(start,item.ms-240000)):start,until_ts_millis:cutoff,limit:400};
   if(!live)params.interval_value=1;
   const data=await this.api(live?minuteLive:minuteHistory,params);
   for(const [ms,val,n] of data){const idx=indexAt(ms,d);if(idx==null||ms>cutoff)continue;
    if(idx===241)item.settled=val;else item.v[idx]=val;
    if(ms>=item.ms){item.ms=ms;item.matched=n}
   }
   if(!live&&!data.length)throw Error('历史分钟尚未返回 '+b[0]);
   item.done=!live&&Boolean(item.ms);this.put(scope,b[0],item);
  });
 }
 async indices(d,live,cutoff,trading){
  const prev=trading.filter(t=>t<d).at(-1);
  const previous=this.get('dapan',prev)??(await this.api(V1+'eastmoney-dapan-flow',{trade_date:prev,page:1,page_size:1}))[0]??{};
  if(previous.trade_date===prev)this.put('dapan',prev,previous);
  const params={symbols:'000001.SH,399001.SZ'};
  if(!live)Object.assign(params,{interval_value:1,since_ts_millis:stamp(d,'09:30'),until_ts_millis:stamp(d,'15:00'),limit:500});
  const result=await this.api(live?V4+'index-realtime-minute-kline':V2+'index_minutes/batch',params);
  return result.map(([code,bars])=>{
   const sh=code==='000001.SH',pts=Array(241).fill(null);
   for(const [ms,v] of bars){const i=indexAt(ms,d);if(i!=null&&i<=240&&ms<=cutoff)pts[i]=v}
   return {name:sh?'上证指数':'深证成指',code,points:pts,prev:Number(previous[sh?'sh_close':'sz_close']??0)};
  });
 }
 async quoteNow(d){
  const rows=(await this.pages(V1+'daec/stocks',{},500)).rows,q={},times={};
  for(const [s,name,ms,p,prev] of rows){const i=indexAt(ms,d);if(i==null||!Number(p)||!Number(prev))continue;
   q[s]=[Number(p),Number(((p/prev-1)*100).toFixed(4))];times[s]=i;
  }
  return {q,times};
 }
 async step(j){
  const d=j.d,live=j.kind==='live',history=j.kind==='history',s=j.stage;
  const tr=await this.trading();
  if(d<shift(today(),-6)||!tr.includes(d)||live&&d!==today())return null;
  if(j.kind==='prices')return this.priceStep(d,s);
  if(j.kind==='audit')return this.auditStep(d);
  const rk=history?d+'-h':d,wk=j.kind+':'+d;
  if(s==='catalog'){
   const ref=await this.reference(d,history,tr);
   if(!ref.ready&&!(await this.loadMembers(d,ref,rk)))return 'catalog';
   if(live&&Date.now()<stamp(d,'09:30')){this.put('sync',d,{ms:Date.now()});return null}
   return 'pick';
  }
  const ref=this.get('ref',rk),{bags,names}=this.inputs(d);
  if(s==='pick'){
   const cutoff=live?Math.min(Date.now(),stamp(d,'15:30')):stamp(d,'15:30');
   let scores,nowPoint,rankAt;
   if(live){
    const shot=await this.snapshot({});
    if(!shot||beijing(shot.ms).slice(0,10)!==iso(d))throw Error('等待当日个股资金快照');
    scores=matchedTotals(ref.pool,bags,shot.amounts);rankAt=beijing(shot.ms).slice(11,16);
    const i=indexAt(shot.ms,d);nowPoint=i==null?null:{m:i,v:shot.v,n:shot.n,raw:'实时'};
   }else{scores=Object.fromEntries(ref.pool.map(b=>[b[0],b[4]]));rankAt='日终'}
   const picked=choose(ref.pool,scores,bags);
   if(!picked.length)throw Error('等待可排序的行业与概念资金');
   this.put('work',wk,{picked,rankAt,nowPoint,cutoff,cursor:0,inputCount:picked.filter(b=>scores[b[0]]>0).length});
   return 'curves';
  }
  const work=this.get('work',wk);
  if(s==='curves'){
   await this.curves(d,work.picked,work.cursor,live,work.cutoff);
   work.cursor+=10;this.put('work',wk,work);
   return work.cursor<work.picked.length?'curves':history?'slices':'market';
  }
  if(s==='slices'){
   const k=work.sliceIndex??0,raw=rawTimes[k];
   const snap=await this.snapshot({date:d,time:raw.replace(':','')});
   if(snap&&beijing(snap.ms).slice(0,10)===iso(d)){
    const sums=matchedTotals(work.picked,bags,snap.amounts);
    this.put('slice:'+d,raw,{n:snap.n,v:snap.v,sums,duplicate:raw==='15:00'&&await fingerprint(snap.amounts)===this.get('raw1445',d)});
    if(raw==='14:45')this.put('raw1445',d,await fingerprint(snap.amounts));
   }
   work.sliceIndex=k+1;this.put('work',wk,work);return work.sliceIndex<rawTimes.length?'slices':'market';
  }
  if(s==='market'){
   const prior=this.get('days',d);
   work.warnings=[];
   try{work.indices=await this.indices(d,live,work.cutoff,tr)}
   catch(e){
    work.indices=prior?.market?.indices??[];
    work.warnings.push('指数行情延迟');
    if(e.retryMs)this.put('sys','pause',Date.now()+e.retryMs);
   }
   if(live){
    const previousByCode=new Map((prior?.boards??[]).map(b=>[b.code,b.latestQ]));
    work.latest=work.picked.map(b=>previousByCode.get(b[0])??null);
    try{
     if(this.get('sys','pause')>Date.now())throw Error('Cooling down');
     const {q,times}=await this.quoteNow(d);
     work.latest=work.picked.map(b=>{
      const bag=bags[b[0]],a=leaders(bag,q);
      if(a.n)a.m=bag.reduce((latest,stock)=>Math.max(latest,times[stock]??0),0);
      return a;
     });
    }catch(e){
     work.warnings.push('成分股行情延迟');
     if(e.retryMs)this.put('sys','pause',Date.now()+e.retryMs);
    }
   }else{
    work.dapan=(await this.api(V1+'eastmoney-dapan-flow',{trade_date:d,page:1,page_size:1}))[0]??{};
   }
   this.put('work',wk,work);return 'publish';
  }
  if(s==='publish'){
   const prev=this.get('days',d),byCode=Object.fromEntries((prev?.boards??[]).map(b=>[b.code,b]));
   const boards=work.picked.map((b,i)=>{
    const x=this.get((live?'live:':'hist:')+d,b[0]),q=(this.get('core:'+d,b[0])?.q??byCode[b[0]]?.q??[]).map((v,i)=>v?.n>0?v:byCode[b[0]]?.q?.[i]??v);
    return {code:b[0],name:b[1],kind:b[2],level:b[3],official:live?null:b[4],n:bags[b[0]].length,matched:x.matched,v:x.v,settled:x.settled,q,latestQ:live?work.latest[i]:null}
   });
   const counts=Array.from({length:241},(_,i)=>boards.reduce((v,b)=>v+(b.v[i]!=null?1:0),0));
   let last=counts.findLastIndex(n=>n>0);if(last<0)throw Error('等待当日板块分钟数据');
   const mostRecent=last;
   if(live){for(let i=mostRecent-1;i>=Math.max(0,mostRecent-2);i--)if(counts[i]>counts[last])last=i}
   let audit=prev?.map??[],marketPoints=new Map((this.get('market',d)??[]).map(p=>[p.m,p]));
   const raw=Object.fromEntries(this.entries('slice:'+d));
   if(Object.keys(raw).length){
    const dup=raw['15:00']?.duplicate;audit=[];if(history)marketPoints=new Map();
    for(const h of rawTimes){
     if(live&&stamp(d,h)>work.cutoff)continue;
     const snap=raw[h];if(!snap){audit.push([h,null,0,0,'等待切片']);continue}
     const sums=boards.map(b=>snap.sums[b.code]),[idx,hits]=align(h,sums,boards,d,dup);
     audit.push([h,idx==null?null:hm(idx),snap.n,hits,idx==null?'时间待核':h==='14:45'&&dup?'与 15:00 重复':idx===241?'盘后核定':idx===0?'开盘切片':'板块分钟比对']);
     if(idx==null)continue;
     marketPoints.set(idx,{m:idx,v:snap.v,n:snap.n,raw:h});
     if(history&&(idx===0||idx===241))boards.forEach((b,k)=>{if(sums[k]!=null){if(idx===0)b.v[0]=sums[k];else b.settled=sums[k]}});
    }
   }
   if(work.nowPoint)marketPoints.set(work.nowPoint.m,work.nowPoint);
   const latestPoint=work.nowPoint??null;
   const end=last===240&&boards.every(b=>NUM(b.settled))?241:last;
   if(live&&prev?.live&&prev.last>end)throw Error('等待分钟进度追平');
   const seenNames={};
   for(const b of boards){
    b.v=b.v.slice(0,last+1);
    b.q=Array.from({length:Math.floor(last/15)+1},(_,i)=>b.q[i]??{n:0,up:[],down:[]});
    for(const q of [...b.q,b.latestQ].filter(Boolean))for(const [s] of [...q.up,...q.down])seenNames[s]=names[s]??prev?.names?.[s]??s;
   }
   const points=[...marketPoints.values()].sort((a,b)=>a.m-b.m);
   const snapshot={date:d,live,last:end,asof:hm(end),fetched:beijing().slice(0,19).replace('T',' '),sdk:'FtShare API',boards,names:seenNames,map:audit,
    market:{points:points.filter(x=>x.m<=end),dapan:work.dapan??{},indices:work.indices,livePoint:latestPoint},warnings:work.warnings??[],
    minuteCoverage:counts[last],latestPublished:hm(mostRecent),industryCount:ref.industryCount,conceptCount:ref.conceptCount,selection:live?'当日个股实时资金聚合':'东财日终',
    catalogDate:ref.catalogDate,inputCount:work.inputCount,outputCount:boards.length-work.inputCount,rankingAt:work.rankAt};
   await this.publish(snapshot);
   this.put('market',d,points);this.put('days',d,snapshot);this.put('sync',d,{ms:Date.now()});this.put('errors',d,null);
   const target=Math.floor(last/15)*15;
   const need=boards.some(b=>{const q=this.get('core:'+d,b.code);return !q||q.until<target||!live&&!q.archive});
   if(need)this.queue(d,'prices','plan');
   if(live&&rawTimes.some(h=>stamp(d,h)<=Date.now()-60000&&!raw[h]))this.queue(d,'audit','slices');
   this.trim();
   return null;
  }
  throw Error('Unknown collection stage');
 }
 trim(){
  const before=shift(today(),-9);
  if(this.get('sys','trimmed')===today())return;
  for(const {s,k} of this.db.exec('SELECT s,k FROM docs').toArray()){
   const d=(s+' '+k).match(/20\d{6}/)?.[0];if(d&&d<before)this.db.exec('DELETE FROM docs WHERE s=? AND k=?',s,k);
  }
  this.put('sys','trimmed',today());
 }
 async auditStep(d){
  const ref=this.get('ref',d);if(!ref?.ready)return null;
  // In the afternoon a labelled bucket can contain observations up to 14 minutes later.
  const available=rawTimes.filter(h=>stamp(d,h)+(h>='13:00'&&h<'15:00'?15:1)*60000<=Date.now());
  const raw=available.find(h=>!this.get('slice:'+d,h));if(!raw)return null;
  const snap=await this.snapshot({date:d,time:raw.replace(':','')});
  if(!snap||beijing(snap.ms).slice(0,10)!==iso(d))return null;
  const {bags}=this.inputs(d),sums=matchedTotals(ref.pool,bags,snap.amounts);
  const same=raw==='15:00'&&await fingerprint(snap.amounts)===this.get('raw1445',d);
  this.put('slice:'+d,raw,{n:snap.n,v:snap.v,sums,duplicate:same});
  if(raw==='14:45')this.put('raw1445',d,await fingerprint(snap.amounts));
  return available.some(h=>!this.get('slice:'+d,h))?'slices':null;
 }
 // Existing daily rows remain readable during the transition to grouped quote storage.
 quoteValues(d, field) {
  const readiness = field === 'ready';
  const values = Object.fromEntries(this.entries((readiness ? 'quote-ready:' : 'price:') + d));
  for (const [, group] of this.entries('quote-group:'+d)) {
   for (const [symbol, entry] of Object.entries(group)) {
    if (readiness) values[symbol] = entry.ready;
    else {
     const code = symbol.split('.')[0];
     values[code] = {...values[code], ...entry.points};
    }
   }
  }
  return values;
 }
 saveQuoteGroups(d, job, batches) {
  const groups = new Map();
  const scope = 'quote-group:'+d;
  for (const {symbols, changed} of batches) {
   for (const symbol of symbols) {
    const groupId = symbol.slice(0,4);
    if (!groups.has(groupId)) groups.set(groupId,this.get(scope,groupId) ?? {});
    const group = groups.get(groupId);
    group[symbol] = {
     ready: {until:job.until,kind:job.live?'live':'archive'},
     points: {...group[symbol]?.points, ...changed[symbol.split('.')[0]]}
    };
   }
  }
  for (const [id, group] of groups) this.put(scope,id,group);
 }
 async priceStep(d,stage){
  const snap=this.get('days',d);if(!snap)return null;
  const live=d===today()&&snap.live,pk='prices:'+d;
  const {bags,names}=this.inputs(d);
  if(stage==='plan'){
   let limits=this.get('limits',d);
   if(!Object.keys(limits??{}).some(symbol=>/^\d{6}\.(?:SH|SZ|BJ)$/.test(symbol))){const pre=await this.pages(V1+'stk-limit',{instrument_type:'stock',trade_date:d},200);limits=Object.fromEntries(pre.rows);if(!pre.rows.length)throw Error('等待昨收报价');this.put('limits',d,limits)}
   const selected=snap.boards.map(b=>b.code),codes=new Set(selected.flatMap(c=>bags[c]??[]));
   const until=Math.floor(Math.min(240,snap.last)/15)*15,kind=live?'live':'archive';
   const checked=this.quoteValues(d,'ready');
   const eligible=Object.keys(limits).filter(s=>codes.has(s.split('.')[0]));
   if(!eligible.length)throw Error('成分股与昨收代码未匹配');
   const symbols=eligible.filter(s=>!(checked[s]?.kind===kind&&checked[s].until>=until)).sort();
   this.put('work',pk,{selected,symbols,cursor:0,until,live});return 'batches';
  }
  const job=this.get('work',pk);
  if(stage==='batches'){
   const limits=this.get('limits',d),groups=[];
   const chunkSize=job.live?20:12;
   for(let j=0;j<8&&job.cursor<job.symbols.length;j++,job.cursor+=chunkSize)groups.push(job.symbols.slice(job.cursor,job.cursor+chunkSize));
   const batches = await mapLimit(groups,async symbols=>{
    let rows;
    if(job.live)rows=await this.api(V4+'stock-realtime-minute-kline',{symbols:symbols.join(',')});
    else{
     const common={symbols:symbols.join(','),adjust_kind:'none',since_ts_millis:stamp(d,'09:30')};
     const [quarter,open]=await Promise.all([this.api(V2+'stock_minutes/batch',{...common,until_ts_millis:stamp(d,'15:00'),interval_value:15,limit:400}),this.api(V2+'stock_minutes/batch',{...common,until_ts_millis:stamp(d,'09:30'),interval_value:1,limit:1})]);rows=[...quarter,...open];
    }
    const changed={};
    for(const [s,bars] of rows){const code=s.split('.')[0],q=changed[code]??(changed[code]={});
     for(const [ms,price,vol] of bars){const i=indexAt(ms,d);if(i!=null&&i<=job.until&&i%15===0&&price>0&&vol>0&&limits[s]>0)q[i]=[price,Number(((price/limits[s]-1)*100).toFixed(4))]}
    }
    return {symbols, changed};
   });
   this.ctx.storage.transactionSync(() => {
    this.saveQuoteGroups(d,job,batches);
    this.put('work',pk,job);
   });
   return job.cursor<job.symbols.length?'batches':'rank';
  }
  const prices=Object.entries(this.quoteValues(d,'points')),tables=[];
  for(let i=0;i<=job.until;i+=15)tables.push(Object.fromEntries(prices.filter(([,q])=>q[i]).map(([s,q])=>[s,q[i]])));
  for(const c of job.selected){
   const q=tables.map(t=>leaders(bags[c]??[],t));this.put('core:'+d,c,{q,until:job.until,archive:!job.live});
   const b=snap.boards.find(v=>v.code===c);if(b){b.q=q;for(const row of q)for(const [s] of [...row.up,...row.down])snap.names[s]=names[s]??s}
  }
  snap.fetched=beijing().slice(0,19).replace('T',' ');this.put('days',d,snap);
  if(!job.live)await this.publish(snap);
  return null;
 }
}
