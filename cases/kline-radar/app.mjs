import {extract,describe} from './markers.mjs';
import {candleChart} from './chart.mjs';
const $=id=>document.getElementById(id);
const text=(id,v)=>$(id).textContent=v;
const dir={bullish:'看涨',bearish:'看跌'};
const states={confirmed:'已确认',candidate:'候选',failed:'已失效',forming:'形成中'};
const pct=x=>+(x*100).toFixed(1)+'%';
const pageSize=8;
const recentDays=3;
const shortDate=d=>Number(d.slice(5,7))+' 月 '+Number(d.slice(8))+' 日';
const shapes={
 '双重顶':'1,22 9,15 17,4 25,15 34,4 42,15 49,22',
 'V形底':'1,4 10,9 22,23 29,19 40,8 49,3',
 'W底':'1,4 9,14 16,22 25,10 34,22 44,9 49,4',
 '上升旗形':'1,23 11,4 18,14 24,8 31,17 37,11 41,15 49,2',
 '头肩顶':'1,21 9,10 16,17 24,2 32,17 39,10 49,23',
 '头肩底':'1,4 9,15 16,8 24,23 32,8 39,15 49,2',
 '下降三角形':'1,3 11,19 18,8 26,19 32,13 39,19 43,16 49,24',
 '黄金坑':'1,8 10,10 16,7 23,22 30,20 37,7 43,9 49,2',
 '底部双雄':'1,18 8,19 13,5 18,18 27,20 33,3 38,17 44,14 49,8',
 '顶部岛形反转':'1,22 10,14 14,15 18,5 24,3 30,6 34,4 38,16 43,15 49,23',
 '上升三角形':'1,23 10,7 18,19 26,7 34,14 40,7 44,11 49,2',
 '扩散三角形':'1,13 9,9 17,17 25,6 33,21 41,3 49,24'
};
let rows=[],dates=[],date='',pattern='',selected,filtered=[],page=0,desc=true,view='candles',revision=0;
let releaseChart,releaseLarge,dataForSelected,drawId=0,marks,wide=false,aligned=true;
const byRecord=new WeakMap();
const candles=new Map(),pictures=new Map(),snapshots=new Map();
let searchRevision=0;
function el(tag,cls,value){
 const node=document.createElement(tag);node.className=cls;
 if(value!==undefined)node.textContent=value;
 return node;
}
function button(cls,title,click){
 const b=el('button',cls,title);b.type='button';b.onclick=click;return b;
}
async function request(url){
 const res=await fetch(url);
 if(!res.ok)throw Error('暂时无法读取数据');
 return res.json();
}
function overview(){
 const stocks=new Set(rows.map(r=>r.stock_code)).size;
 text('coverage','A 股 · '+stocks+' 只股票，'+rows.length+' 条形态标注');
 const scope=dates.length<recentDays?'近 '+recentDays+' 个交易日已收录 '+dates.length+' 日':'仅展示近 '+recentDays+' 个交易日';
 text('searchScope',scope+' · 优先查 '+shortDate(date));
 const groups=new Map();
 for(const r of rows){
  if(!groups.has(r.pattern))groups.set(r.pattern,[]);
  groups.get(r.pattern).push(r);
 }
 if(!groups.has(pattern))pattern='';
 const balance=$('balance');
 balance.replaceChildren();
 const bar=el('div','ratio');
 for(const k of ['bullish','bearish']){
  const n=rows.filter(r=>r.direction===k).length;
  const b=button(k,dir[k]+' '+n,()=>{$('direction').value=$('direction').value===k?'':k;filter()});
  b.dataset.direction=k;
  b.title=dir[k]+'占 '+pct(n/rows.length);
  const piece=el('i',k);piece.style.width=pct(n/rows.length);bar.append(piece);
  if(k==='bearish')balance.append(bar);
  balance.append(b);
 }
 const counts=$('statusCounts');
 counts.replaceChildren();
 for(const [key,name] of Object.entries(states)){
  const n=rows.filter(r=>r.status===key).length;
  if(!n)continue;
  const b=button('state '+key,name,()=>{
   $('status').value=$('status').value===key?'':key;
   filter();
  });
  b.append(el('strong','',n));b.dataset.status=key;counts.append(b);
 }
 const group=$('patterns');group.replaceChildren();
 group.style.setProperty('--patterns',groups.size);
 for(const [key,values] of [...groups].sort((a,b)=>b[1].length-a[1].length)){
  const b=button('shape','',()=>{pattern=pattern===key?'':key;filter()});
  b.dataset.pattern=key;
  const dirs=new Set(values.map(r=>r.direction));
  const tone=dirs.size===1?values[0].direction:'mixed';
  const icon=el('span',tone);
  if(shapes[key])icon.innerHTML='<svg viewBox="0 0 50 26" aria-hidden="true"><polyline points="'+shapes[key]+'"/></svg>';
  b.append(icon,el('span','',key),el('strong','',values.length));
  group.append(b);
 }
}
function matchingRows(records,query){
 const q=query.toUpperCase();
 return q?records.filter(r=>(r.stock_code+r.stock_name).toUpperCase().includes(q)):records;
}
function readSnapshot(day){
 return memo(snapshots,day,async()=>{
  const data=await request('/api/kline-radar/snapshot'+(day?'?date='+day:''));
  if(!day&&data.date===null&&data.dates?.length===0&&data.rows?.length===0)return data;
  if(!Array.isArray(data.rows)||!data.date||(day&&data.date!==day))throw Error('快照不可用');
  return data;
 });
}
async function findDates(query,version){
 const others=dates.filter(d=>d!==date);
 const matches=$('dateMatches');
 text('searchAdvice',others.length?'正在查找其他交易日的标注…':'目前只有这一天的数据，请核对股票简称或代码。');
 if(!others.length)return;
 const results=await Promise.allSettled(others.map(readSnapshot));
 if(version!==searchRevision)return;
 const failed=[];
 for(const [i,result] of results.entries()){
  const day=others[i];
  if(result.status==='rejected'){failed.push(shortDate(day));continue}
  const hits=matchingRows(result.value.rows,query);
  if(!hits.length)continue;
  const label=hits.length===1?hits[0].stock_name+' · '+hits[0].pattern:
   new Set(hits.map(r=>r.stock_code)).size+' 只股票 · '+hits.length+' 条标注';
  const jump=button('dateHit','',async()=>{
   if(version!==searchRevision)return;
   clearConditions();
   await load(day);
   if(date===day&&selected&&matchMedia('(max-width:780px)').matches)$('detail').scrollIntoView({block:'start'});
  });
  jump.append(el('strong','',shortDate(day)),el('span','',label),el('span','arrow','›'));
  matches.append(jump);
 }
 matches.hidden=!matches.childElementCount;
 if(!matches.hidden){
  const hasFilters=pattern||$('status').value||$('direction').value||Number($('confidence').value);
  text('searchAdvice',hasFilters?'点击日期清除筛选，查看匹配标注。':'点击日期查看匹配标注。');
 }else if(!failed.length){
  text('noMatch','近 '+dates.length+' 个交易日未找到「'+query+'」的形态标注');
  text('searchAdvice','请核对股票简称或 6 位代码。');
 }else text('searchAdvice','');
 if(failed.length)$('searchAdvice').append(failed.join('、')+' 的标注暂时无法读取。');
}
function showNoMatches(query,count){
 const missing=query&&!count;
 if(missing){
  text('noMatch',shortDate(date)+' 未找到「'+query+'」的标注');
  findDates(query,searchRevision);
  text('restoreMatches','清空搜索');
 }else{
  const conditions=[pattern,dir[$('direction').value],states[$('status').value]];
  if(Number($('confidence').value))conditions.push('置信度 ≥ '+pct(Number($('confidence').value)));
  text('noMatch',query?'找到 '+count+' 条标注，但未通过筛选':'没有符合筛选条件的标注');
  text('searchAdvice','当前筛选为「'+conditions.filter(Boolean).join('」「')+'」');
  text('restoreMatches',query?'清除筛选，保留搜索词':'清除筛选');
 }
 $('restoreMatches').onclick=()=>{
  if(missing)$('search').value='';
  else clearConditions();
  filter();
  $('search').focus({preventScroll:true});
 };
}
function filter(){
 clearTimeout(searchTimer);
 ++searchRevision;
 $('dateMatches').replaceChildren();$('dateMatches').hidden=true;
 const query=$('search').value.trim();
 const status=$('status').value,direction=$('direction').value,conf=Number($('confidence').value);
 const matches=matchingRows(rows,query);
 filtered=matches.filter(r=>(!pattern||r.pattern===pattern)&&(!direction||r.direction===direction)&&
  (!status||r.status===status)&&r.confidence>=conf);
 document.querySelector('.noRows').hidden=filtered.length>0;
 if(!filtered.length)showNoMatches(query,matches.length);
 filtered.sort((a,b)=>(desc?-1:1)*(a.confidence-b.confidence)||a.stock_code.localeCompare(b.stock_code));
 for(const b of $('patterns').children)b.setAttribute('aria-pressed',b.dataset.pattern===pattern);
 for(const b of $('balance').querySelectorAll('button'))b.setAttribute('aria-pressed',b.dataset.direction===direction);
 for(const b of $('statusCounts').children)b.setAttribute('aria-pressed',b.dataset.status===status);
 $('clear').disabled=!(query||status||direction||conf||pattern||!desc);
 text('order','置信度 '+(desc?'↓':'↑'));
 text('count',filtered.length);
 showPage(0);
}
function showPage(index,within=0){
 page=index;
 const start=page*pageSize,items=filtered.slice(start,start+pageSize);
 const stocks=$('stocks');
 stocks.replaceChildren();
 items.forEach((r,i)=>{
  const b=button('cols item','',()=>{
   choose(r);
   if(matchMedia('(max-width:780px)').matches)$('detail').scrollIntoView({block:'start'});
  });
  const name=el('span','company',r.stock_name);
  name.append(el('small','',r.stock_code));
  const confidence=el('span','score',pct(r.confidence));
  const meter=el('i','');meter.style.setProperty('--p',pct(r.confidence));confidence.append(meter);
  b.append(name,el('span',r.direction,r.pattern),el('span','state '+r.status,states[r.status]||r.status),confidence);
  b.dataset.index=i;
  stocks.append(b);
 });
 $('prev').disabled=!page;
 $('next').disabled=start+pageSize>=filtered.length;
 text('range',items.length?(start+1)+'–'+(start+items.length)+' / '+filtered.length+' 条':'0 条');
 text('page',(items.length?page+1:0)+' / '+Math.ceil(filtered.length/pageSize));
 choose(items[within]);
}
function clearConditions(){
 $('status').value='';$('direction').value='';
 $('confidence').value=0;pattern='';
}
function reset(){
 $('search').value='';desc=true;clearConditions();filter();
}
function move(delta){
 if(!selected)return;
 const index=filtered.indexOf(selected)+delta;
 if(index<0||index>=filtered.length)return;
 if(Math.floor(index/pageSize)!==page)showPage(Math.floor(index/pageSize),index%pageSize);
 else choose(filtered[index]);
}
$('priorStock').onclick=()=>move(-1);
$('nextStock').onclick=()=>move(1);
document.addEventListener('keydown',e=>{
 if(!['ArrowUp','ArrowDown'].includes(e.key)||e.target.closest('input,select,textarea,dialog,[contenteditable]')||
    e.ctrlKey||e.altKey||e.metaKey||$('board').hidden||!selected||$('zoom').open)return;
 e.preventDefault();move(e.key==='ArrowDown'?1:-1);
});
function choose(r){
 selected=r;dataForSelected=null;
 $('priorStock').disabled=r===filtered[0];
 $('nextStock').disabled=r===filtered.at(-1);
 $('selection').hidden=!r;$('empty').hidden=!!r;$('returns').hidden=true;
 for(const b of $('stocks').querySelectorAll('button.item'))b.setAttribute('aria-pressed',filtered[page*pageSize+Number(b.dataset.index)]===r);
 if(!r){releaseChart?.();return}
 $('security').replaceChildren(document.createTextNode(r.stock_name),el('small','',r.stock_code));
 $('tags').replaceChildren(el('b',r.status==='failed'?'expired':r.direction,r.pattern+' · '+(r.status==='failed'?'原':'')+dir[r.direction]),el('span','state '+r.status,states[r.status]||r.status),el('span','', '置信度 '+pct(r.confidence)));
 text('period','15 分钟 · '+r.start_time.slice(5)+' 至 '+r.end_time.slice(5));
 text('phase',r.current_phase||'');
 text('reason',r.rationale||'');
 $('original').disabled=!r.image_hash;
 if(!r.image_hash)view='candles';
 renderVisual();
}
function returns(data){
 const close=data.rows.at(-1);
 const box=$('returns');box.replaceChildren();
 if(!close||close.t.slice(0,10)!==date||close.end!=='15:00'||date===dates[0])return;
 box.hidden=false;box.append(el('span','','后续涨跌'));
 for(const n of [1,3,5]){
  const target=dates[dates.indexOf(date)-n];
  const future=data.later.find(b=>b.t.slice(0,10)===target);
  const change=future?future.c/close.c-1:null;
  const value=change===null?'—':(change>0?'+':'')+(change*100).toFixed(2)+'%';
  box.append(el('span',change>0?'bullish':change<0?'bearish':'',n+' 日 '+value));
 }
}
function memo(cache,key,fn){
 if(!cache.has(key))cache.set(key,fn().catch(e=>{cache.delete(key);throw e}));
 return cache.get(key);
}
function picture(r){
 const src='/api/kline-radar/annotation?id='+r.image_hash;
 // Retain only a few decoded full-size charts. The local server caches the PNG.
 if(pictures.size>=4&&!pictures.has(src))pictures.delete(pictures.keys().next().value);
 return memo(pictures,src,async()=>{
  const img=new Image();img.alt=r.stock_name+'形态标注图';img.src=src;await img.decode();return img;
 });
}
function siblingsCount(r){return rows.filter(x=>x.image_hash===r.image_hash).length}
function drawChart(){
 releaseChart?.();
 releaseChart=candleChart($('visual'),dataForSelected.rows,selected,marks,wide,aligned);
 if($('zoom').open){
  releaseLarge?.();
  releaseLarge=candleChart($('big'),dataForSelected.rows,selected,marks,wide,aligned);
 }
}
async function loadMarkers(id,r,data){
 if((!aligned&&!$('showMarks').checked)||!r.image_hash)return;
 text('markerStatus','核对标注中…');
 try{
  if(!byRecord.has(r)){
   await new Promise(resolve=>setTimeout(resolve,180));
   if(drawId!==id||selected!==r)return;
   const image=await picture(r);
   if(drawId!==id||selected!==r)return;
   const siblings=rows.filter(o=>o.image_hash===r.image_hash);
   const result=extract(image,data.rows,r,siblings);
   byRecord.set(r,describe(result,r));
  }
  if(drawId!==id||selected!==r)return;
  marks=byRecord.get(r);
  if(aligned){
   const image=await picture(r);
   if(drawId!==id||selected!==r)return;
   marks={...marks,image,points:$('showMarks').checked?marks.points.map((p,i)=>({...p,label:'点 '+(i+1),level:false})):[]};
   drawChart();
   const n=marks.points.length;
   text('markerStatus',!marks.grid?'原图未匹配 · 显示近 5 日':marks.grid.count+' 根 K 线'+
    (!$('showMarks').checked?'':n?' · 点击编号查看原图局部':' · 仅显示区间')+(siblingsCount(r)>1?' · 仅选中形态':''));
   return;
  }
  if(!marks.points.length){
   text('markerStatus',marks.ambiguous?'标注重叠，仅显示区间':'关键点未匹配，仅显示区间');
   return;
  }
  text('markerStatus',marks.points.length+' 个匹配点'+(marks.ambiguous||marks.missed?' · 部分匹配':marks.points.length>1?' · 本地连线':''));
  drawChart();
 }catch{
  if(drawId===id&&selected===r)text('markerStatus','原图暂不可用，仅显示区间');
 }
}
$('showMarks').onchange=()=>{
 const id=++drawId;
 marks=undefined;text('markerStatus','');
 if(dataForSelected&&view==='candles'){
  drawChart();loadMarkers(id,selected,dataForSelected);
 }else renderVisual();
};
async function renderVisual(){
 const id=++drawId;
 marks=undefined;text('markerStatus','');
 const r=selected,mode=view,host=$('visual');
 $('showMarks').parentElement.hidden=mode!=='candles'||!r.image_hash;
 if(mode==='candles'&&!r.image_hash)text('markerStatus','无原图，仅显示区间');
 releaseChart?.();releaseChart=null;
 $('aligned').setAttribute('aria-pressed',mode==='candles'&&aligned);
 $('candles').setAttribute('aria-pressed',mode==='candles'&&!wide&&!aligned);
 $('panorama').setAttribute('aria-pressed',mode==='candles'&&wide);
 $('original').setAttribute('aria-pressed',mode==='original');
 $('expand').disabled=true;
 host.replaceChildren(el('div','wait','读取行情中…'));
 try{
  if(mode==='original'){
   host.firstChild.textContent='正在读取标注图…';
   const image=await picture(r);
   if(drawId!==id||selected!==r||view!==mode)return;
   const btn=button('picture','',expand);
   btn.title='查看大图';btn.append(image);host.replaceChildren(btn);
  }else{
   const url='/api/kline-radar/candles?date='+date+'&code='+r.stock_code;
   if(!candles.has(url)){
    await new Promise(resolve=>setTimeout(resolve,110));
    if(drawId!==id||selected!==r||view!==mode)return;
   }
   const data=await memo(candles,url,()=>request(url));
   if(drawId!==id||selected!==r||view!==mode)return;
   if(!data.rows.length){host.replaceChildren(el('div','wait',r.image_hash?'当日分钟行情缺失，可查看原图。':'该股票仅有形态标注，暂无分钟行情和原图。'));return}
   dataForSelected=data;
   drawChart();
   loadMarkers(id,r,data);
   returns(data);
  }
  $('expand').disabled=false;
 }catch{
  if(drawId!==id||selected!==r||view!==mode)return;
  const msg=el('div','wait',mode==='candles'?'分钟行情暂时不可用':'暂时无法读取标注图');
  host.replaceChildren(msg);
 }
}
function expand(){
 const box=$('big');
 text('zoomTitle',selected.stock_name+' · '+selected.pattern+' · '+date);
 $('zoom').showModal();
 if(view==='original'){
  const img=$('visual').querySelector('img').cloneNode();
  img.onclick=()=>img.classList.toggle('actual');box.replaceChildren(img);
 }else if(dataForSelected)releaseLarge=candleChart(box,dataForSelected.rows,selected,marks,wide,aligned);
}
$('expand').onclick=expand;
$('zoom').onclose=()=>{releaseLarge?.();$('big').replaceChildren()};
$('close').onclick=()=>$('zoom').close();
$('zoom').onclick=e=>{if(e.target===$('zoom'))$('zoom').close()};
async function load(d){
 if(d&&!dates.includes(d))return;
 const current=++revision;clearTimeout(searchTimer);++drawId;++searchRevision;
 $('board').hidden=true;$('notice').hidden=false;text('notice','正在读取形态标注…');
 try{
  const result=await readSnapshot(d);
  if(current!==revision)return;
  if(!d&&!result.date){
   text('coverage','A 股');
   text('notice','尚无本地快照。请按案例说明采集数据后重启预览。');
   return;
  }
  if(!d){
   dates=[...new Set([result.date,...result.dates.filter(day=>day<result.date).sort().reverse()])].slice(0,recentDays);
   snapshots.set(result.date,Promise.resolve(result));
  }
  ({date,rows}=result);candles.clear();
  $('date').replaceChildren(...dates.map(day=>new Option(day,day)));$('date').value=date;
  $('newer').disabled=date===dates[0];$('older').disabled=date===dates.at(-1);
  if(!rows.length){text('coverage','A 股');text('notice','该交易日暂无形态标注');return}
  $('notice').hidden=true;$('board').hidden=false;
  overview();filter();
  if(result.charts!=null&&result.charts<new Set(rows.map(r=>r.stock_code)).size)$('coverage').append(' · '+result.charts+' 只含分钟行情');
  if(result.offline)$('coverage').append(' · 本机缓存，仅部分股票有图');
  if(result.stale)$('coverage').append(' · 更新检查失败，显示上次快照');
 }catch{
  if(current!==revision)return;
  text('notice','快照暂时无法读取。');
 }
}
$('older').onclick=()=>load(dates[dates.indexOf(date)+1]);
$('newer').onclick=()=>load(dates[dates.indexOf(date)-1]);

$('date').onchange=e=>load(e.target.value);
$('prev').onclick=()=>showPage(page-1);
$('next').onclick=()=>showPage(page+1);
$('clear').onclick=reset;
$('order').onclick=()=>{desc=!desc;filter()};
$('aligned').onclick=()=>{aligned=true;wide=false;view='candles';renderVisual()};
$('candles').onclick=()=>{aligned=false;wide=false;view='candles';renderVisual()};
$('panorama').onclick=()=>{aligned=false;wide=true;view='candles';renderVisual()};
$('original').onclick=()=>{view='original';renderVisual()};
let searchTimer;
$('search').oninput=()=>{
 ++searchRevision;
 $('dateMatches').hidden=true;
 clearTimeout(searchTimer);searchTimer=setTimeout(filter,180);
};
for(const id of ['direction','status','confidence'])$(id).onchange=filter;
load();
