let market=null, indicesNodes=[], rankNodes=[];
const minuteNodes=$('indices'), rankList=$('rankList'),stockRows=$('stockRows');
function rebuildSide(){
 market=DATA.market;minuteNodes.replaceChildren();rankList.replaceChildren();
 indicesNodes=market.indices.map(index=>{
 const el=document.createElement('div');
 el.innerHTML='<div class="index-name"></div><div class="index-value"><span></span><small></small></div>';
 el.firstChild.textContent=index.name;minuteNodes.append(el);
 return [el.querySelector('span'),el.querySelector('small')];
});
rankNodes=BOARDS.map((_,r)=>{
 const btn=document.createElement('button');btn.type='button';btn.className='rankrow';
 btn.innerHTML='<span class="ranknum"></span><span class="rankname"></span><span class="rankval"></span><span class="rankbar"></span>';
 btn.children[0].textContent=String(r+1).padStart(2,'0');rankList.append(btn);return btn;
});
 $('rankCount').textContent=N+' 个板块 · 亿元';
}
const stocksHtml=(data)=>data.length?data.map(([code,price,pct])=>
 '<div class="stockrow"><div class="stockname"><span>'+esc(DATA.names[code])+'</span><small>'+esc(code)+'</small></div><span class="stockprice">'+price.toFixed(2)+'</span><span class="stockpct '+colorClass(pct)+'">'+signed(pct,2)+'%</span></div>'
).join(''):'<div class="small">该时点暂无可比报价</div>';
function esc(x){return String(x).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}
function currentQuotes(){
 const b=BOARDS[state.selected],t=Math.floor(Math.min(240,state.time)/15),q=b.q[t];
 if(state.follow&&DATA.live&&b.latestQ?.n)return {b,t:b.latestQ.m,q:b.latestQ};
 return {b,t:t*15,q:q||{n:0,up:[],down:[]}};
}
function showStocks(){
 const {b,t,q}=currentQuotes();
 $('pickName').textContent=b.name;$('pickCode').textContent=b.code;$('stockStamp').textContent=clock(t)+' 行情';
 const rows=q[state.lagging?'down':'up'];
 if(rows.length)stockRows.innerHTML=stocksHtml(rows);
 else stockRows.innerHTML='<div class="small">'+(DATA.live&&state.follow?'成分股实时行情暂未到达':'该时点的成分股回放行情暂无数据')+'</div>';
 $('stockCount').textContent='报价覆盖 '+q.n+' / '+b.n+' 只';
 $('flowCount').textContent='资金匹配 '+b.matched+' 只';
 $('leaders').setAttribute('aria-pressed',!state.lagging);$('laggards').setAttribute('aria-pressed',state.lagging);
}
function renderRank(i){
 const order=state.ascending?ranks[i].slice().reverse():ranks[i];
 const peak=Math.max(...order.map(id=>Math.abs(sample(id,i))||0),.01);
 order.forEach((id,r)=>{
  const row=rankNodes[r],b=BOARDS[id],v=sample(id,i);
  row.dataset.board=id;row.classList.toggle('picked',id===state.selected);row.setAttribute('aria-pressed',id===state.selected);
  row.children[1].textContent=b.name;row.children[2].textContent=signed(v,2);row.children[2].className='rankval '+colorClass(v);
  row.style.setProperty('--tone',tone(v));row.style.setProperty('--bar',((Math.abs(v)||0)/peak*50)+'%');
 });
 $('rankStamp').textContent=phaseName(i);$('rankIn').setAttribute('aria-pressed',!state.ascending);$('rankOut').setAttribute('aria-pressed',state.ascending);
}
function sparkline(current){
 const totals=market.points.slice(),extra=state.follow&&DATA.live?market.livePoint:null;
 if(extra&&(!totals.length||extra.m>totals[totals.length-1].m))totals.push(extra);
 const points=totals.filter(p=>p.m<=current||p===extra),last=points.at(-1),tot=totals;
 if(!last){$('spark').replaceChildren();return null}
 const low=Math.min(0,...tot.map(p=>p.v)),high=Math.max(...tot.map(p=>p.v));
 const xy=p=>[2+Math.min(p.m,240)/240*296,31-(p.v-low)/(high-low||1)*29],zero=xy({m:0,v:0})[1];
 const pointsString=points.map(p=>xy(p).join(' ')).join(' L'),[lastX,lastY]=xy(last),color=tone(last.v);
 $('spark').innerHTML='<defs><linearGradient id="sparkFill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="'+color+'" stop-opacity=".15"/><stop offset="1" stop-color="'+color+'" stop-opacity=".015"/></linearGradient></defs><path d="M2 '+zero+'H298" stroke="var(--rule)" stroke-dasharray="2 3" stroke-width=".75"/><path d="M2 '+zero+' L'+pointsString+' L'+lastX+' '+zero+' Z" fill="url(#sparkFill)"/><path d="M'+pointsString+'" fill="none" stroke="'+color+'" stroke-width="1.7" stroke-linejoin="round"/><circle cx="'+lastX+'" cy="'+lastY+'" r="2.4" fill="'+color+'"/>';
 return last;
}
let sideMinute=-1;
function updateSide(force=false){
 const i=Math.floor(state.time);
 if(!force&&sideMinute===i)return;
 sideMinute=i;
 $('scrub').value=i;$('scrub').setAttribute('aria-valuetext',phaseName(i));$('scrub').style.setProperty('--pct',(i/Math.max(1,endMinute)*100)+'%');
 $('playerTime').textContent=i===241?'15:30':clock(i);
 const p=sparkline(i),value=p?p.v/CENTS_PER_100M_YUAN:NaN;
 $('marketCount').textContent=p?(p.n??market.count).toLocaleString()+' 只 · 个股资金':'等待个股资金';
 $('marketAmount').textContent=signed(value,2);$('marketAmount').className='market-num '+colorClass(value);
 $('marketStamp').textContent=!p?'—':p.m===241?'15:30 核定':clock(p.m)+' 实测';
 $('marketRef').textContent=i===241&&market.dapan?.main_net!=null?'东财日终 '+signed(+market.dapan.main_net,2)+' 亿':p?'最近实测 '+clock(p.m):'—';
 market.indices.forEach((index,j)=>{
  const v=index.points[Math.min(240,i)],pct=v!=null&&index.prev>0?(v/index.prev-1)*100:NaN;
  indicesNodes[j][0].textContent=v==null?"—":fmt(v,2);indicesNodes[j][1].textContent=signed(pct,2)+'%';indicesNodes[j][1].className=colorClass(pct);
 });
 renderRank(i);showStocks();if(DATA.live&&!state.follow)showStatus();
}
function playState(on){
 state.playing=on;lastTick=0;
 $('play').innerHTML=icon(on?'pause':'play')+(on?'暂停':'播放');$('play').setAttribute('aria-label',on?'暂停回放':'播放回放');
}
function render(instant=false,now=performance.now()){
 if(!DATA)return;
 drawChart(now,instant);updateSide();
 if(state.hover&&!$('modal').open)drawTooltip(state.hover);
}
function seek(t,autoplay=false){
 if(!DATA)return;
 if(state.follow){state.follow=false;buildScene();showStatus()}
 state.time=Math.min(endMinute,Math.max(0,t));playState(autoplay);render(true);
}
function toggle(){
 if(!DATA)return;
 if(state.playing){playState(false);state.time=Math.floor(state.time);render(true)}
 else if(state.time>=endMinute)seek(0,true);
 else playState(true);
}
let lastTick=0,remainingPaint=0;
function frame(now){
 if(DATA&&state.playing&&document.visibilityState==='visible'&&!$('modal').open){
  if(lastTick){
   state.time=Math.min(endMinute,state.time+Math.min(100,now-lastTick)*.0036*state.speed);
   if(state.time>=endMinute)playState(false);
  }
  lastTick=now;render(false,now);remainingPaint=12;
 }else{
  lastTick=0;
  if(remainingPaint>0){render(false,now);remainingPaint--}
 }
 requestAnimationFrame(frame);
}
function paint(){remainingPaint=12;render(true)}
$('play').onclick=toggle;$('replay').onclick=()=>seek(0,true);
$('scrub').addEventListener('input',e=>seek(Number(e.target.value)));
$('jump').addEventListener('change',e=>{if(e.target.value!==''){seek(Number(e.target.value));e.target.selectedIndex=0;e.target.blur()}});
document.querySelectorAll('[data-speed]').forEach(button=>button.onclick=()=>{
 state.speed=+button.dataset.speed;
 document.querySelectorAll('[data-speed]').forEach(b=>b.setAttribute('aria-pressed',b===button));
});
$('scale').onclick=()=>{state.adaptive=!state.adaptive;$('scale').setAttribute('aria-pressed',state.adaptive);paint()};
function changeSort(asc){state.ascending=asc;rankList.scrollTop=0;renderRank(Math.floor(state.time))}
$('rankIn').onclick=()=>changeSort(false);$('rankOut').onclick=()=>changeSort(true);
$('leaders').onclick=()=>{state.lagging=false;showStocks()};$('laggards').onclick=()=>{state.lagging=true;showStocks()};
function clearHover(){if(!state.hover)return;state.hover=null;$('tooltip').hidden=true;drawChart(performance.now(),true)}
function selectBoard(id,dialog=false){
 state.selected=id;showStocks();renderRank(Math.floor(state.time));
 if(dialog){clearHover();openDialog('board')}
}
rankList.addEventListener('click',e=>{const row=e.target.closest('.rankrow');if(row)selectBoard(+row.dataset.board)});
function chooseMode(portrait){
 state.portrait=portrait;state.clean=false;
 document.body.classList.toggle('portrait',portrait);document.body.classList.remove('clean');
 $('portrait').setAttribute('aria-pressed',portrait);$('desktop').setAttribute('aria-pressed',!portrait);
 clearHover();if(DATA){buildScene();paint()}
}
$('portrait').onclick=()=>chooseMode(true);$('desktop').onclick=()=>chooseMode(false);
function cleanMode(on){if(!state.portrait)return;state.clean=on;if(on){clearTimeout(notify.timer);$('toast').hidden=true}document.body.classList.toggle('clean',on);clearHover();if(on)window.scrollTo(0,0);buildScene();paint()}
$('clean').onclick=()=>cleanMode(true);
svg.addEventListener('dblclick',()=>{if(state.clean)cleanMode(false)});
document.addEventListener('keydown',e=>{
 if(!DATA||!$('dayCard').hidden||$('modal').open||e.altKey||e.metaKey||e.ctrlKey)return;
 if(e.key==='Escape'){if(state.clean)cleanMode(false);else clearHover();return}
 if(e.target.closest('button,a,input,select,textarea'))return;
 if(e.code==='Space'){e.preventDefault();toggle()}
 if(e.key.toLowerCase()==='h'&&state.portrait){e.preventDefault();cleanMode(!state.clean)}

 if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
  e.preventDefault();seek(e.key==='Home'?0:e.key==='End'?endMinute:Math.floor(state.time)+(e.key==='ArrowRight'?1:-1));
 }
});
function boardAtPointer(e){
 const box=svg.getBoundingClientRect(),x=(e.clientX-box.left)*geom.W/box.width,y=(e.clientY-box.top)*geom.H/box.height;
 const hit=e.target.closest('[data-board],[data-dot],[data-guide]');
 if(hit)return {id:Number(hit.dataset.board??hit.dataset.dot??hit.dataset.guide),m:null};
 if(x<geom.left-3||x>geom.right+2||y<geom.top-4||y>geom.bottom+4)return null;
 const m=Math.max(0,Math.min(240,(x-geom.left)/geom.sx));if(m>Math.min(endMinute,240)+.1)return null;const future=m>Math.min(240,state.time)+.85;
 let id=null,best=8*geom.W/box.width;
 for(let j=0;j<N;j++){
  if(future&&state.hover?.id!==j)continue;
  const dist=Math.abs(geom.y(splines[j].at(m))-y);
  if(dist<best){best=dist;id=j}
 }
 return id===null?null:{id,m:Math.round(m)};
}
let tipKey='';
function drawTooltip(hover){
 const i=hover.m??Math.floor(state.time),id=hover.id,b=BOARDS[id],v=sample(id,i),key=id+'/'+i;
 const tip=$('tooltip');
 if(key!==tipKey||tip.hidden){
  tipKey=key;
  const prev=i>0?sample(id,i-1):null,rank=ranks[i].indexOf(id)+1;
  tip.innerHTML='<div class="tip-top"><strong>'+esc(b.name)+'</strong><span class="mono small">'+phaseName(i)+'</span></div><div class="tip-numbers"><b class="'+colorClass(v)+'">'+signed(v,4)+'</b><span class="small">亿元</span></div><div class="small">'+esc(b.kind)+' · 第 '+rank+' / '+N+' 名'+(prev!==null?' · '+(i===241?'核定差额':'较上分钟')+' '+signed(v-prev,3)+' 亿':' · 开盘切片')+'</div>';
 }
 tip.hidden=false;
 const w=tip.offsetWidth,h=tip.offsetHeight;
 const left=hover.x+w+19>innerWidth?hover.x-w-12:hover.x+13;
 const top=hover.y+h+16>innerHeight?hover.y-h-10:hover.y+12;
 tip.style.left=Math.max(5,Math.min(innerWidth-w-5,left))+'px';tip.style.top=Math.max(5,Math.min(innerHeight-h-5,top))+'px';
}
svg.addEventListener('pointermove',e=>{
 if(e.pointerType==='touch'||state.clean||$('modal').open)return;
 const hit=boardAtPointer(e);
 if(!hit){clearHover();return}
 state.hover={...hit,x:e.clientX,y:e.clientY};drawTooltip(state.hover);drawChart();
});
svg.addEventListener('pointerleave',clearHover);
svg.addEventListener('click',e=>{
 if(state.clean){cleanMode(false);return}
 const hit=boardAtPointer(e);if(hit)selectBoard(hit.id,state.portrait||matchMedia('(max-width:820px)').matches);
});
svg.addEventListener('keydown',e=>{
 if(e.key==='Enter'&&e.target.matches('.hitpill')){e.preventDefault();selectBoard(+e.target.dataset.board,state.portrait||geom.compact)}
});
function notify(message){const el=$('toast');el.textContent=message;el.hidden=false;clearTimeout(notify.timer);notify.timer=setTimeout(()=>el.hidden=true,2500)}
let openOn='audit',tab='close',resumeDialog=false;
function table(head,rows){
 return '<div class="tablebox"><table class="tbl"><thead><tr>'+head.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function closeTable(){
 const n=x=>x==null?'—':signed(x/CENTS_PER_100M_YUAN,4);
 return '<p>'+dayISO(DATA.date)+' · 单位为亿元。差额按 15:30 核定减去东财日终计算。盘中尚未发布的数值留空。</p>'+
 table(['板块','15:00 实测','15:30 核定','东财日终','差额','匹配 / 在籍'],BOARDS.map(b=>[b.name,n(b.v[240]),n(b.settled),n(b.official),n(b.settled!=null&&b.official!=null?b.settled-b.official:null),b.matched+' / '+b.n]))+
 '<p>资金流覆盖沪深股票。成分名单可含北交所和无资金记录的股票；各板块可以重叠。</p>';
}
function alignmentTable(){
 return '<p>原始个股桶按当日在籍成分股聚合，与带分钟时间戳的板块记录逐点对照。只将有时间依据的观测用于回放。</p>'+
 table(['原始桶','对齐时刻','个股数','金额相符','结果'],DATA.map.map(([raw,to,n,k,note])=>[raw,to||'—',n.toLocaleString(),n?k+' / '+N:'—',note]))+
 '<p>午休时间已折叠。盘后核定值独立保留在最后一帧，缺失记录显示空值。</p>';
}
function sourceNotes(){
 return '<h3>板块选择</h3><p>'+dayISO(DATA.date)+' 的板块样本来自'+esc(DATA.selection)+'。目录参考日 '+dayISO(DATA.catalogDate)+'，其中行业 '+DATA.industryCount+' 个、概念 '+DATA.conceptCount+' 个。过滤风格、宽基、持仓属性等标签，按净额选入流入 '+DATA.inputCount+' 个、流出 '+DATA.outputCount+' 个。选样时点为 '+esc(DATA.rankingAt)+'，相同成分集合去重。</p>'+
 '<h3>实时与历史数据</h3><p>FtShare Python SDK '+esc(DATA.sdk)+'。当前日期的曲线读取 v4 板块实时分钟资金流，历史日期读取 v2 板块历史分钟资金流。两者均使用 cumulative 和 net_inflow_main，以元取数，按亿元展示。本次曲线来源为 '+(DATA.live?'v4 实时分钟':'v2 历史分钟')+'。个股快照与东财成分用于筛选、分时核对和大盘合计。历史开盘采用真实个股切片，日终对照来自 eastmoney_sector_flow。</p>'+
 '<h3>报价与更新时间</h3><p>跟随实时时，大盘和核心成分分别标出自身最新报价时间。拖动时间轴或查看历史时，成分股按最近已完成的 15 分钟报价排名；09:30 使用开盘分钟。指数为同分钟行情，涨跌幅按昨收计算。曲线在连续实测点间平滑绘制，缺失分钟留断点。最近取数时间为 '+esc(DATA.fetched)+'（北京时间）。</p>';
}
function boardDetail(){
 const {b,t,q}=currentQuotes();
 return '<p>'+esc(b.kind)+' · '+esc(b.code)+'　资金匹配 '+b.matched+' / '+b.n+' 只　报价 '+clock(t)+' · '+q.n+' 只</p><h3>涨幅前 3</h3>'+stocksHtml(q.up)+'<h3>涨幅后 3</h3>'+stocksHtml(q.down)+'<p>价格单位为元，涨跌幅以该交易日昨收为基准。</p>';
}
function dialogContent(){
 $('modalTitle').textContent=openOn==='board'?BOARDS[state.selected].name+' · 核心成分股':'数据核验';
 const tabs=$('dialogTabs');tabs.replaceChildren();tabs.hidden=openOn==='board';
 if(openOn==='board'){$('modalBody').innerHTML=boardDetail();return}
 for(const [key,name] of [['close','收盘核对'],['times','切片对齐'],['source','数据口径']]){
  const b=document.createElement('button');b.setAttribute('role','tab');b.setAttribute('aria-selected',tab===key);b.dataset.tab=key;b.textContent=name;b.onclick=()=>{tab=key;dialogContent()};tabs.append(b);
 }
 $('modalBody').innerHTML=tab==='close'?closeTable():tab==='times'?alignmentTable():sourceNotes();$('modalBody').scrollTop=0;
}
function openDialog(which){
 if(!DATA)return;
 resumeDialog=state.playing;playState(false);clearHover();openOn=which;tab='close';dialogContent();$('modal').showModal();
}
$('audit').onclick=()=>openDialog('audit');$('closeModal').onclick=()=>$('modal').close();
$('modal').addEventListener('click',e=>{if(e.target===$('modal')){const r=$('modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('modal').close()}});
$('modal').addEventListener('close',()=>{if(resumeDialog)playState(true);resumeDialog=false});
async function exportPNG(){
 const button=$('export');if(button.disabled||!DATA)return;
 button.disabled=true;const wasPlaying=state.playing,exportDay=DATA.date,exportTime=state.time,portraitMode=state.portrait;
 playState(false);clearHover();render(true);
 let url,downloadUrl;
 try{
  const poster=svg.cloneNode(true),w=geom.W,h=geom.H,scale=state.portrait?1440/w:Math.max(2,2400/w);
  poster.removeAttribute('class');poster.removeAttribute('style');poster.setAttribute('width',w);poster.setAttribute('height',h);
  poster.querySelector('[data-capture-brand]').setAttribute('display','inline');
  poster.querySelector('[data-screen-credit]').setAttribute('display','none');
  poster.querySelector('[data-foot-stamp]').textContent=captureCredit(exportTime>=241);
  poster.querySelectorAll('.hitpill').forEach(n=>n.setAttribute('opacity',1));
  // The exported SVG is a separate document. Carry over its resolved theme colors.
  const theme = getComputedStyle(svg);
  for (const token of ['ink', 'muted', 'rule', 'paper', 'soft', 'axis', 'red', 'blue', 'inflow-bg', 'outflow-bg']) {
    poster.style.setProperty('--' + token, theme.getPropertyValue('--' + token).trim());
  }
  const blob=new Blob([new XMLSerializer().serializeToString(poster)],{type:'image/svg+xml;charset=utf-8'});url=URL.createObjectURL(blob);
  const img=new Image();img.src=url;await img.decode();
  const canvas=document.createElement('canvas');canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  const png=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('空图像')),'image/png'));
  downloadUrl=URL.createObjectURL(png);const a=document.createElement('a');a.href=downloadUrl;
  a.download='板块资金动向_'+dayISO(exportDay)+'_'+clock(exportTime).replace(':','')+(exportTime>=241?'_盘后核定':'')+(portraitMode?'_9x19':'')+'.png';
  document.body.append(a);a.click();a.remove();notify('已导出 '+canvas.width+' × '+canvas.height+' PNG');
 }catch(error){notify('PNG 导出失败 · '+error.message)}
 finally{if(url)URL.revokeObjectURL(url);if(downloadUrl)setTimeout(()=>URL.revokeObjectURL(downloadUrl),15000);button.disabled=!DATA;if(wasPlaying&&DATA?.date===exportDay)playState(true)}
}
$('export').onclick=exportPNG;
let sizePending=false;
function onSize(){
 if(sizePending)return;sizePending=true;requestAnimationFrame(()=>{
  sizePending=false;if(!DATA)return;const next=dimensions();
  if(!geom||next.W!==geom.W||next.H!==geom.H){clearHover();buildScene();paint()}
 });
}
new ResizeObserver(onSize).observe(svg.parentElement);window.addEventListener('resize',onSize);
requestAnimationFrame(frame);
