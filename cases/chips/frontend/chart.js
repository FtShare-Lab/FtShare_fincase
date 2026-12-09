const $ = selector => document.querySelector(selector);
function openMobileChart() {
  const menu = $('.directory-toggle');
  if (matchMedia('(max-width:940px)').matches && menu?.getAttribute('aria-expanded') === 'true') menu.click();
}
if (document.readyState === 'complete') openMobileChart();
else window.addEventListener('load',openMobileChart,{once:true});
const plot = $('#plot');
const ctx = plot.getContext('2d');
const tip = $('#quote-tip');
const volumeFormat = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:4});
let inspectedBin = null;
function hideTip() {
  tip.hidden = true;
  plot.removeAttribute('aria-describedby');
}
function updateTip() {
  if (tip.hidden) return;
  const bar = bars[index];
  $('#quote-date').textContent = bar.date;
  for (const field of ['open','high','low','close']) $('#quote-'+field).textContent = price(bar[field]);
  $('#quote-volume').textContent = volumeFormat.format(bar.volume);
  const detail = $('#quote-density');
  detail.hidden = inspectedBin === null;
  if (!detail.hidden) {
    const relative = model.density[index][inspectedBin];
    detail.textContent = price(model.priceCenters[inspectedBin])+currency()+' · 相对峰值密度 '+(relative*100).toFixed(1)+'%';
  }
}

let orderFlows={};
const names = {
  '510300.SH':'沪深300ETF', '510050.SH':'上证50ETF', '510500.SH':'中证500ETF',
  '159915.SZ':'创业板ETF', '588000.SH':'科创50ETF', '600519.SH':'贵州茅台',
  '688981.SH':'中芯国际', 'NVDA':'英伟达', '00700.HK':'腾讯控股'
};
let funds, symbol, bars, model, index, geometry;
let manualPrices=null;
let range = '1y';
let startIndex = 0, endIndex = 0;
let raster, rasterTheme;
const track = $('#window-track');
function anniversary(years) {
  const date = new Date(bars.at(-1).date);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}
function preset(value) {
  manualPrices=null;
  if (value.endsWith('y') && bars[0].date > anniversary(parseInt(value))) value = '0';
  range = value;
  endIndex = bars.length - 1;
  startIndex = value.endsWith('y') ? bars.findIndex(b=>b.date >= anniversary(parseInt(value))) :
    value === '0' ? 0 : Math.max(0, bars.length - Number(value));
}
function clamp(i) { return Math.min(endIndex, Math.max(startIndex, i)); }

let timer=null, replay=false;
const isMainlandStock=code=>['600519.SH','688981.SH'].includes(code);
const isHK=()=>symbol.endsWith('.HK');
const currency=()=>isHK()?'港元':symbol==='NVDA'?'美元':'元';
const assetTitle=()=>names[symbol];
const sources={};
const adjustments={};
const price = n => n.toFixed((isHK()||symbol==='NVDA'||isMainlandStock(symbol))?2:3);

const fmtDay = d => d.replaceAll('-','.');
function selectFund(code) {
  hideTip();
  const previousDate = bars && index !== bars.length-1 ? bars[index]?.date : undefined;
  stop();replay=false;
  symbol = code;
  bars = funds[code];
  $('#fund-title').textContent = assetTitle();
  $('#ticker').textContent = code;
  $('#sample-change').hidden=true;
  const fundList=$('.funds');
  for(const b of fundList.children){
    b.setAttribute('aria-pressed',String(b.dataset.symbol===code));
    if(b.dataset.symbol===code && fundList.scrollWidth>fundList.clientWidth){
      fundList.scrollLeft+=b.getBoundingClientRect().left-fundList.getBoundingClientRect().left-(fundList.clientWidth-b.offsetWidth)/2;
    }
  }
  history.replaceState(null,'','#'+code);
  const missing=!bars?.length;
  $('#chart-body').hidden=missing;
  $('#side-panel').hidden=missing;
  $('#unavailable').hidden=!missing;
  for(const row of $('#feed-list').children){
    row.classList.toggle('selected-feed',row.dataset.tool===sources[code]);
    row.querySelector('small').hidden=row.dataset.tool!==sources[code];
  }
  if(missing){
    model=null;geometry=null;index=null;
    $('#missing-message').textContent=code+' 的本次查询未取得日线，暂无筹码分布可播放。';
    $('#through').textContent='';
    $('#period').textContent='';$('#flow-source').textContent='';
    return;
  }
  model = ChipEngine.computeChipDensity(bars);
  raster = null;
  preset(range || '1y');
  for (const b of $('.ranges').children) b.disabled = b.dataset.range.endsWith('y') ? bars[0].date > anniversary(parseInt(b.dataset.range)) : Number(b.dataset.range)>bars.length;
  const match = bars.findIndex(b=>b.date===previousDate);
  index = match<0 ? bars.length-1 : clamp(match);
  $('#through').textContent = '数据截至 '+fmtDay(bars.at(-1).date);
  for(const el of document.querySelectorAll('.currency'))el.textContent=currency();
  $('#period').textContent = assetTitle()+' · '+adjustments[code]+' · '+bars[0].date+' 至 '+bars.at(-1).date+'，共 '+bars.length+' 个交易日。';
  const flow=orderFlows[code];
  if(flow){
    const dates=Object.keys(flow.days).sort();
    $('#flow-source').textContent='分单资金流 · '+flow.source+(dates.length?' · '+dates[0]+' 至 '+dates.at(-1):'')+'。大单与小单为各档每日净流入金额，大单不含超大单。';
  }else $('#flow-source').textContent='';
  $('#play').disabled=false;
  update();
}
function update() {
  const m=model.metrics[index], peak=model.density[index].indexOf(Math.max(...model.density[index]));
  $('#close').textContent=price(m.close);
  $('#avg-cost').textContent=m.mass>0 ? price(m.avgCost) : '—';
  $('#profit-ratio').textContent=m.mass>0 ? (m.profitRatio*100).toFixed(1)+'%' : '—';
  updateTip();
  $('#peak').textContent=price(model.priceCenters[peak]);
  $('#band').textContent=price(m.p10)+' – '+price(m.p90);
  $('#concentration').textContent=m.mass>0 ? (m.concentration90*100).toFixed(1)+'%' : '—';
  $('#day').value=m.date;
  $('#profile-date').textContent=m.date;
  $('#profile-date').dateTime=m.date;
  updateOrderStats(m.date);
  $('#prev').disabled=index<=startIndex;$('#next').disabled=index===endIndex;
  for(const b of $('.ranges').children)b.setAttribute('aria-pressed',String(b.dataset.range===range));
  plot.setAttribute('aria-label',assetTitle()+'，'+m.date+'，收盘 '+price(m.close)+currency()+'，密度峰值 '+$('#peak').textContent+currency()+'。左右方向键切换交易日。');
  const span = Math.max(1,bars.length-1);
  track.style.setProperty('--start',100*startIndex/span+'%');
  track.style.setProperty('--end',100*endIndex/span+'%');
  for(const [handle,value,min,max] of [[$('#window-start'),startIndex,0,endIndex],[$('#window-end'),endIndex,startIndex,bars.length-1]]) {
    handle.setAttribute('aria-valuemin',min); handle.setAttribute('aria-valuemax',max);
    handle.setAttribute('aria-valuenow',value); handle.setAttribute('aria-valuetext',bars[value].date);
  }
  draw();
}
// Use one scale for the whole visible window, including while stepping or playing.
function priceWindow(start) {
  let low = Infinity, high = -Infinity;
  for (let i = start; i <= endIndex; i++) {
    const density = model.density[i];
    const peakBin = density.indexOf(Math.max(...density));
    low = Math.min(low, bars[i].low, model.priceEdges[peakBin]);
    high = Math.max(high, bars[i].high, model.priceEdges[peakBin + 1]);
  }
  const margin = Math.max((high - low) * 0.05, model.binWidth);
  return {low: Math.max(0, low - margin), high: high + margin};
}
function updateOrderStats(date){
  const series=orderFlows[symbol], day=series?.days[date];
  const amount=n=>n==null?'暂无':(n>0?'+':'')+(n/10000).toLocaleString('zh-CN',{maximumFractionDigits:2})+' 万元';
  $('#flow-values').hidden=!day;
  $('#flow-large').value=amount(day?.large); $('#flow-small').value=amount(day?.small);
  $('#flow-status').textContent=day?'正值为净流入，负值为净流出。':series?'该交易日暂无分单数据。':'该标的暂无已核实的分单数据。';
}
function drawOrderSeries(left,right,top,bottom,step,colors,rule,muted){
  const days=orderFlows[symbol].days;
  let scale=0;
  for(let i=startIndex;i<=endIndex;i++){
    const d=days[bars[i].date];
    if(d)scale=Math.max(scale,Math.abs(d.large??0),Math.abs(d.small??0));
  }
  const mid=(top+bottom)/2, half=(bottom-top)/2;
  ctx.textAlign='left';ctx.fillStyle=muted;
  ctx.fillText('分单净流入 / 亿元',1,top-7);
  for(const [i,name] of ['大单','小单'].entries()){
    const x=108+i*49;
    ctx.save();ctx.strokeStyle=colors[i];ctx.setLineDash(i?[3,2]:[]);ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(x,top-11);ctx.lineTo(x+10,top-11);ctx.stroke();ctx.restore();
    ctx.fillText(name,x+13,top-7);
  }
  ctx.textAlign='right';
  for(const [n,y] of [[scale,top],[0,mid],[-scale,bottom]]){
    if(!scale && y!==mid)continue;
    ctx.fillText(String(Number((n/1e8).toPrecision(2))),left-5,y+3);
  }
  ctx.fillStyle=rule;ctx.fillRect(left,mid,right-left,1);
  ctx.save();ctx.beginPath();ctx.rect(left,top-1,right-left,bottom-top+2);ctx.clip();
  for(const [field,color,dash] of [['large',colors[0],[]],['small',colors[1],[4,2]]]){
    ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=1.5;ctx.setLineDash(dash);ctx.beginPath();
    let connected=false;
    for(let i=startIndex;i<=(replay?index:endIndex);i++){
      const n=days[bars[i].date]?.[field];
      if(n==null){connected=false;continue;}
      const x=left+(i-startIndex+.5)*step,y=mid-n/(scale||1)*half;
      if(connected)ctx.lineTo(x,y);else {ctx.moveTo(x,y);ctx.fillRect(x-.6,y-.6,1.2,1.2);}
      connected=true;
    }
    ctx.stroke();
  }
  ctx.restore();
}
function priceAxis(low, high, height) {
  const top=23, bottom=height-24;
  const y=p=>bottom-(p-low)/(high-low)*(bottom-top);
  const ticks=Array.from({length:5},(_,i)=>low+i*(high-low)/4);
  return {top,bottom,y,ticks};
}
function draw() {
  if(!model)return;
  const w=plot.clientWidth,h=plot.clientHeight;
  if(!w||!h)return;
  const dpr=window.devicePixelRatio||1;
  if(plot.width!==Math.round(w*dpr)||plot.height!==Math.round(h*dpr)){plot.width=Math.round(w*dpr);plot.height=Math.round(h*dpr);}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  const css=getComputedStyle($('.chips'));
  const color=k=>css.getPropertyValue(k).trim();
  const ink=color('--ft-ink'),muted=color('--ft-muted'),rule=color('--ft-rule');
  const palette=[1,2,3,4,5].map(i=>color('--color-'+i));
  function shade(value) {
    const f=Math.min(3.9999,Math.max(0,value)*4),lo=Math.floor(f);
    const channel = pos => {
      const a=parseInt(palette[lo].slice(pos,pos+2),16),b=parseInt(palette[lo+1].slice(pos,pos+2),16);
      return Math.round(a+(b-a)*(f-lo));
    };
    return 'rgb('+[1,3,5].map(channel).join(',')+')';
  }
  const colors=Array.from({length:128},(_,i)=>shade(i/127));
  const left=model.priceMax>=1000?58:48,profileWidth=Math.min(140,Math.max(45,w*.14)),profileX=w-profileWidth;
  const right=profileX-(w<500?8:16);
  const hasOrders=Boolean(orderFlows[symbol] && Object.keys(orderFlows[symbol].days).length);
  const flowHeight=hasOrders?Math.min(94,Math.max(52,Math.round(h*.23))):0;
  const start=startIndex,count=endIndex-start+1,step=(right-left)/count;
  const {low, high} = manualPrices ?? (range === '0' ? {low:model.priceMin,high:model.priceMax} : priceWindow(start));
  const {top,bottom,y,ticks}=priceAxis(low,high,h-flowHeight);
  geometry={left,right,step,start,top,priceBottom:bottom,bottom:h-24,low,high};
  const binH = model.binWidth / (high - low) * (bottom - top);
  const line=(x1,y1,x2,y2,stroke)=>{ctx.strokeStyle=stroke;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()};
  const label=(s,x,y,align='left')=>{ctx.textAlign=align;ctx.fillStyle=muted;ctx.fillText(s,x,y)};
  ctx.font='11px system-ui, sans-serif';ctx.lineWidth=1;
  label('价格 / '+currency(),1,12);
  ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
  // Cache one pixel per date and price bin so scrubbing does not repaint every cell.
  const themeKey = palette.join(',');
  if (!raster || rasterTheme !== themeKey) {
    rasterTheme = themeKey;
    raster = document.createElement('canvas');
    raster.width = bars.length; raster.height = model.priceCenters.length;
    const buffer = raster.getContext('2d');
    model.density.forEach((density,day)=>density.forEach((d,bin)=>{
      buffer.fillStyle = colors[Math.round(d*127)];
      buffer.fillRect(day,raster.height-1-bin,1,1);
    }));
  }
  const drawn = (replay ? index : endIndex)-start+1;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(raster,start,0,drawn,raster.height,left,y(model.priceEdges.at(-1)),step*drawn,binH*raster.height);
  if($('#candles').checked){
    const cw=Math.max(1,Math.min(step*.59,10));
    for(let i=start;i<=(replay?index:endIndex);i++){
      const b=bars[i],x=left+(i-start+.5)*step;
      const stroke=color(b.close>=b.open?'--rise':'--fall');
      line(x,y(b.high),x,y(b.low),stroke);ctx.fillStyle=stroke;
      ctx.fillRect(x-cw/2,Math.min(y(b.open),y(b.close)),cw,Math.max(1,Math.abs(y(b.open)-y(b.close))));
    }
  }
  const x=left+(index-start+.5)*step;
  ctx.setLineDash([3,3]);line(x,top,x,bottom,ink);ctx.setLineDash([]);
  ctx.restore();
  for(const p of ticks){
    const yy=y(p);
    label(price(p),left-6,yy+3,'right');line(left-3,yy,left,yy,rule);
  }
  label(w<520?'日分布':'所选日成交分布',w-1,12,'right');
  const density=model.density[index], peak=density.indexOf(Math.max(...density));
  ctx.save();ctx.beginPath();ctx.rect(profileX,top,profileWidth,bottom-top);ctx.clip();
  density.forEach((d,i)=>{
    ctx.fillStyle=i===peak?ink:colors[Math.round(48+d*79)];
    ctx.fillRect(profileX,y(model.priceEdges[i+1]),d*(profileWidth-2),Math.max(1,binH-.45));
  });
  ctx.restore();line(profileX-.5,top,profileX-.5,bottom,rule);
  if(hasOrders){
    drawOrderSeries(left,right,bottom+21,h-24,step,[color('--large-flow'),color('--small-flow')],rule,muted);
    ctx.setLineDash([3,3]);line(x,bottom+21,x,h-24,muted);ctx.setLineDash([]);
  }
  const tickCount=Math.min(count,w<550?3:5);
  for(let i=0;i<tickCount;i++){
    const pos=Math.round((count-1)*i/Math.max(1,tickCount-1));
    label(count>150 ? bars[start+pos].date.slice(0,7) : bars[start+pos].date.slice(5),left+(pos+.5)*step,h-8,i===0?'left':i===tickCount-1?'right':'center');
  }
}
function select(i){
  if(!bars)return;
  const picked=clamp(i);
  if(index!==picked){index=picked;update()}
}
function stop(){
  clearInterval(timer);timer=null;
  $('#play').textContent='播放演示';
}
function schedule(){
  clearInterval(timer);
  timer=setInterval(()=>{
    select(index+1);
    if(index===endIndex){stop();replay=false;draw()}
  },800/Number($('#speed').value));
}
function inspect(i){
  stop();replay=false;select(i);draw();
}
$('#play').onclick=()=>{
  if(!model)return;
  if(timer!==null){stop();return}
  replay=true;
  if(index===endIndex)select(startIndex);
  $('#play').textContent='暂停演示';
  draw();schedule();
};
$('#sample-play').onclick=()=>{
  selectFund('510300.SH');
  $('#play').focus();
  $('#play').click();
};
$('#speed').onchange=()=>{if(timer!==null)schedule()};
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
function pickPoint(e){
  if(!geometry)return;
  const {x,y}=chartPoint(e), g=geometry;
  if (x<g.left || x>g.right || y<g.top || y>g.bottom) { hideTip(); return; }
  const cursorPrice=g.high-(y-g.top)/(g.priceBottom-g.top)*(g.high-g.low);
  inspectedBin=y<=g.priceBottom && cursorPrice>=model.priceMin && cursorPrice<=model.priceMax
    ? Math.min(model.bins-1,Math.floor((cursorPrice-model.priceMin)/model.binWidth)) : null;
  tip.classList.toggle('tip-left',x>plot.clientWidth/2);
  tip.hidden=false;
  plot.setAttribute('aria-describedby','quote-tip');
  const picked=clamp(g.start+Math.floor((x-g.left)/g.step));
  if (picked===index && !replay) updateTip();
  else inspect(picked);
}
// Freeze coordinates at pointer-down so a changing scale cannot amplify a drag.
let gesture=null;
const limited=(n,min,max)=>Math.max(min,Math.min(max,n));
function chartPoint(event){
  const rect=plot.getBoundingClientRect();
  return {x:event.clientX-rect.left,y:event.clientY-rect.top};
}
function hitMode({x,y}){
  if(!geometry)return null;
  const {left,right,top,bottom,priceBottom}=geometry;
  if(x>=0 && x<left && y>=top && y<=priceBottom)return 'price';
  if(x<left || x>right || y<top)return null;
  return y>bottom?'time':'pan';
}
function zoomDates(start,end,fraction,factor){
  const count=end-start+1;
  const width=limited(Math.round(count*factor),Math.min(2,bars.length),bars.length);
  const left=limited(Math.round(start+(count-width)*fraction),0,bars.length-width);
  changeWindow(left,left+width-1);
}
function panDates(start,end,shift){
  const offset=limited(Math.round(shift),-start,bars.length-1-end);
  changeWindow(start+offset,end+offset);
}
plot.addEventListener('pointerdown',event=>{
  const point=chartPoint(event), mode=hitMode(point);
  if(!mode || gesture || event.button!==0 || !event.isPrimary)return;
  gesture={...point,mode,id:event.pointerId,start:startIndex,end:endIndex,g:geometry,moved:false};
  plot.setPointerCapture(event.pointerId);
});
plot.addEventListener('pointermove',event=>{
  const point=chartPoint(event);
  if(!gesture){
    const mode=hitMode(point);
    plot.style.cursor=mode==='price'?'ns-resize':mode==='time'?'ew-resize':mode==='pan'?'grab':'default';
    if(timer===null && event.pointerType==='mouse')pickPoint(event);
    return;
  }
  const {id,start,end,g,mode}=gesture;
  if(event.pointerId!==id)return;
  const dx=point.x-gesture.x,dy=point.y-gesture.y;
  if(!gesture.moved && Math.abs(mode==='price'?dy:dx)<4)return;
  hideTip();
  gesture.moved=true;
  stop();replay=false;
  if(mode==='pan'){
    plot.style.cursor='grabbing';
    panDates(start,end,-dx/g.step);
  }else if(mode==='time'){
    zoomDates(start,end,(gesture.x-g.left)/(g.right-g.left),Math.exp(-dx*2/(g.right-g.left)));
  }else{
    const fraction=limited((g.priceBottom-gesture.y)/(g.priceBottom-g.top),0,1);
    const anchor=g.low+fraction*(g.high-g.low);
    const span=limited((g.high-g.low)*Math.exp(-dy*2/(g.priceBottom-g.top)),model.binWidth,(model.priceMax-model.priceMin)*8);
    const low=Math.max(0,anchor-span*fraction);
    manualPrices={low,high:low+span};draw();
  }
});
plot.addEventListener('pointerup',event=>{
  if(gesture?.id!==event.pointerId)return;
  if(!gesture.moved && gesture.mode==='pan')pickPoint(event);
  gesture=null;
  plot.releasePointerCapture(event.pointerId);plot.style.cursor='';
});
plot.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse') hideTip()});
document.addEventListener('pointerdown',event=>{
  if (event.target!==plot && !event.target.closest('.playback-controls')) hideTip();
});
document.addEventListener('keydown',event=>{if(event.key==='Escape') hideTip()});
plot.addEventListener('lostpointercapture',()=>{gesture=null;plot.style.cursor=''});
plot.addEventListener('wheel',event=>{
  const point=chartPoint(event),mode=hitMode(point);
  if(!mode || mode==='price' || !bars?.length)return;
  hideTip();
  event.preventDefault();
  const unit=event.deltaMode===1?16:event.deltaMode===2?plot.clientWidth:1;
  if(event.shiftKey || Math.abs(event.deltaX)>Math.abs(event.deltaY)){
    panDates(startIndex,endIndex,(event.deltaX || event.deltaY)*unit/geometry.step);
  }else{
    const factor=Math.exp(limited(event.deltaY*unit,-160,160)*.004);
    zoomDates(startIndex,endIndex,(point.x-geometry.left)/(geometry.right-geometry.left),factor);
  }
},{passive:false});
plot.addEventListener('dblclick',event=>{
  if(!hitMode(chartPoint(event)))return;
  hideTip();
  stop();replay=false;preset('1y');index=clamp(index);update();
});
plot.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();inspect(index+(e.key==='ArrowLeft'?-1:1))}});
$('#prev').onclick=()=>inspect(index-1);$('#next').onclick=()=>inspect(index+1);
$('#candles').onchange=draw;
$('.ranges').onclick=e=>{if(!bars||!e.target.matches('[data-range]'))return;stop();replay=false;preset(e.target.dataset.range);index=clamp(index);update()};
function changeWindow(start, end) {
  if(start === startIndex && end === endIndex)return;
  stop();replay=false;range=null;
  startIndex=start;endIndex=end;index=clamp(index);update();
}
let drag;
track.addEventListener('pointerdown',e=>{
  if(!model || e.button!==0 || drag)return;
  const edge=e.target.id;
  if(!['window-start','window-end','window-selection'].includes(edge))return;
  drag={edge,id:e.pointerId,x:e.clientX,start:startIndex,end:endIndex};
  track.setPointerCapture(e.pointerId);
});
track.addEventListener('pointermove',e=>{
  if(!drag || drag.id!==e.pointerId)return;
  const delta=Math.round((e.clientX-drag.x)*(bars.length-1)/track.clientWidth);
  if(drag.edge==='window-start')changeWindow(Math.max(0,Math.min(drag.end,drag.start+delta)),drag.end);
  else if(drag.edge==='window-end')changeWindow(drag.start,Math.min(bars.length-1,Math.max(drag.start,drag.end+delta)));
  else {
    const shift=Math.max(-drag.start,Math.min(bars.length-1-drag.end,delta));
    changeWindow(drag.start+shift,drag.end+shift);
  }
});
track.addEventListener('lostpointercapture',()=>{drag=null});
track.addEventListener('keydown',e=>{
  if(!model || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  const left=e.target.id==='window-start';
  const current=left?startIndex:endIndex, min=left?0:startIndex, max=left?endIndex:bars.length-1;
  const value=e.key==='Home'?min:e.key==='End'?max:Math.max(min,Math.min(max,current+(e.key==='ArrowLeft'?-1:1)));
  changeWindow(left?value:startIndex,left?endIndex:value);
});
new ResizeObserver(()=>{hideTip();draw()}).observe(plot);
new MutationObserver(draw).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
const marketLabels = {
  ft_v2_etf_candlesticks_batch: '内地 ETF',
  ft_v2_stock_candlesticks_batch: 'A 股',
  ft_v1_eastmoney_us_stock_daily_ohlc: '美股',
  ft_v2_hk_hk_candlesticks: '港股'
};
function renderSources(){
  const feedList=$('#feed-list');
  for(const tool of new Set(Object.values(sources))){
    const codes=Object.keys(names).filter(code=>sources[code]===tool);
    if(!codes.length)continue;
    const row=document.createElement('div');
    row.dataset.tool=tool;
    const heading=document.createElement('dt');
    heading.textContent=marketLabels[tool]+' · '+adjustments[codes[0]];
    const current=document.createElement('small');
    current.textContent='当前标的';
    heading.append(current);
    const description=document.createElement('dd');
    const endpoint=document.createElement('code');
    endpoint.textContent=tool;
    const instruments=document.createElement('span');
    instruments.textContent=codes.map(code=>names[code]+'（'+code+'）').join('、');
    description.append(endpoint,instruments);
    row.append(heading,description);
    feedList.append(row);
  }
}
try{
  funds={};
  const snapshots=await Promise.allSettled(['snapshot.json','a-example.json','us-example.json','hk-example.json','order-flow.json'].map(async file=>{
    const response=await fetch('./'+file,{cache:'no-cache'});
    if(!response.ok)throw Error('无法加载快照');
    return response.json();
  }));
  for(const result of snapshots){
    if(result.status!=='fulfilled')continue;
    const snapshot=result.value;
    if(snapshot.unit==='CNY'){orderFlows=snapshot.funds;continue;}
    Object.assign(funds,snapshot.funds);
    for(const code of Object.keys(snapshot.funds)){
      sources[code]=snapshot.source;
      adjustments[code]=snapshot.adjust==='forward'?'前复权日线':'未复权日线';
    }
  }
  if(!Object.keys(funds).length)throw Error('无法加载快照');
  renderSources();
  for(const [code,name] of Object.entries(names)){
    const b=document.createElement('button');b.dataset.symbol=code;b.textContent=code.endsWith('.HK')?'港股 · '+name+'（'+code+'）':code==='NVDA'?'美股 · '+name+'（NVDA）':isMainlandStock(code)?'A股 · '+name+'（'+code+'）':name;b.onclick=()=>selectFund(code);$('.funds').append(b);
  }
  function openFromHash(){
    const hash=location.hash.slice(1);
    const aliases={'QQQ':'NVDA','02800.HK':'00700.HK'};
    const code=Object.hasOwn(aliases,hash)?aliases[hash]:hash;
    selectFund(Object.hasOwn(names,code)?code:Object.keys(names)[0]);
    if(hash==='02800.HK'){
      $('#sample-change').textContent='盈富基金暂无 FtShare 日线。当前展示腾讯控股（00700.HK）的筹码分布。';
      $('#sample-change').hidden=false;
    }
  }
  openFromHash();window.addEventListener('hashchange',openFromHash);
}catch{
  $('#error').hidden=false;$('#error').textContent='暂时无法读取日线，请刷新重试。';
}
