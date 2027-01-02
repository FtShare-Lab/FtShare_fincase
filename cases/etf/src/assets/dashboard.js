import {createChartQueue,showChartError,hasNewLiveSnapshot} from './chart-loading.js';
import { fundStartDate, cumulativeWindow, cumulativeExcess, FLOW_ISSUE_LABELS } from './flow-math.js';
import { createRadar } from './radar.js';
/* FtShare data service. Historical provenance remains in the stored snapshot. */
(async function(){
'use strict';
const $=id=>document.getElementById(id), charts={}, colors={red:'#d93630',green:'#0aa06e',blue:'#4c7bf3',orange:'#e8862e'};
const radar=document.documentElement.dataset.radar==='on'?createRadar($('radar')):null;
if(radar){$('radar').hidden=false;document.querySelectorAll('[data-radar-link]').forEach(e=>e.hidden=false);const label=document.querySelector('.sidebar-heading div>span');if(label)label.textContent='异动雷达 · 9 张图表';if(location.hash==='#radar')requestAnimationFrame(()=>$('radar').scrollIntoView({block:'start'}));}
const finite=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v));
const fmt=(v,n=2)=>finite(v)?Number(v).toLocaleString('zh-CN',{minimumFractionDigits:n,maximumFractionDigits:n}):'--';
const sign=(v,n=2)=>finite(v)?(v>0?'+':'')+fmt(v,n):'--';
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cst=()=>seed?.demo?seed.demo.as_of+'T15:00:00.000Z':new Date(Date.now()+8*3600000).toISOString();
const storageKey=key=>'ftshare-oss:'+document.documentElement.dataset.dataMode+':'+key;
const boardKey='ftshare-board-v2',liveKey='ftshare-last-live-v2';
try{for(const key of ['ftshare-board-v1','ftshare-last-live-v1'])localStorage.removeItem(storageKey(key));}catch{}
let broadSelection=null,broadResetZoom=false,broadRangeInitialized=false;
let seed,live,remaining=1,picked='';
async function get(path){const r=await window.ftInitialFetch(path);const d=await r.json();if(!r.ok)throw new Error(d.error||'数据暂不可用');if(document.documentElement.dataset.dataMode==='demo'?d.provider!=='Demo':!['FTShare','FTShare+PublicSources'].includes(d.provider))throw new Error('数据来源校验失败');return d;}
const chartElements=[...document.querySelectorAll('.chart-wrap>.chart,.chart-wrap>#chart')];
async function loadChartEngine(){
 if(await window.ftChartReady)return;
 if(globalThis.echarts)return Promise.resolve();
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='/echarts.min.js';
  const timeout=setTimeout(reject,10000);
  script.onload=script.onerror=()=>{
   clearTimeout(timeout);
   if(globalThis.echarts)resolve();else reject();
  };
  document.head.append(script);
 });
}
function tag(id,text,kind=''){const e=$(id);if(e){e.textContent=text;e.className='tag '+kind;}}
function saved(key){try{return JSON.parse(localStorage.getItem(storageKey(key))||'null');}catch{return null;}}
function save(key,value){try{localStorage.setItem(storageKey(key),JSON.stringify(value));}catch{}}
function safely(label,job){try{return job();}catch(error){console.error(label+'暂不可用');return null;}}
function combineLive(next,prior){
 if(!prior||next.date!==prior.date)return next;
 next.bars=next.bars.map((v,i)=>{if(finite(v))return v;if(finite(prior.bars?.[i])&&prior.coverage?.[i]===20){next.coverage[i]=20;return prior.bars[i];}return null;});
 next.closes=next.closes.map((v,i)=>finite(v)?v:prior.closes?.[i]??null);
 const old=new Map((prior.table||[]).map(r=>[r.symbol,r]));
 next.table=next.table.map(r=>{const p=old.get(r.symbol);return p?{...r,price:finite(r.price)?r.price:p.price,amount:finite(r.amount)?r.amount:p.amount,pct:finite(r.pct)?r.pct:p.pct}:r;});
 next.amount=next.table.length===20&&next.table.every(r=>finite(r.amount))?next.table.reduce((s,r)=>s+r.amount,0):null;
 next.pre_close=next.pre_close??prior.pre_close;
 next.last_complete_minute=next.slots.filter((t,i)=>finite(next.bars[i])&&next.coverage[i]===20).at(-1)||null;
 next.cumulative=cumulativeWindow(next.slots,next.bars).values;
 return next;
}
function chartTheme(){
 const dark=document.documentElement?.dataset?.theme==='dark';
 return dark?{dark:true,text:'#dfedf0',muted:'#91a8b2',grid:'#28414b',axis:'#49616b',surface:'#10242e',soft:'#142c36',accent:'#59d8bd',ink:'#e1f8f0',red:'#ff8a97',green:'#4ad6b0',blue:'#71a4ff',orange:'#f1bd63',purple:'#c1a0ff',categories:['#71a4ff','#48cbb5','#efbd6a','#b69ae7','#ef93aa','#79bad1','#dfaa79','#a2b4c0','#87ce9c','#d6c276','#a6a8f2','#dea3ce']}:{dark:false,text:'#163039',muted:'#6e8189',grid:'#e3ebee',axis:'#b7c9ce',surface:'#ffffff',soft:'#f7fafa',accent:'#087f73',ink:'#163039',red:'#ce4657',green:'#138b70',blue:'#3374e6',orange:'#d69b29',purple:'#8863ce',categories:['#2b6de0','#0a9d8f','#dc9635','#8b65c7','#d7607a','#5a92ab','#bc6e32','#6b7e8b','#54aa68','#b39b36','#7477d1','#c373ac']};
}
const compactCharts=matchMedia('(max-width:700px), (max-width:940px) and (pointer:coarse)');
function compactLayout(o){
 // Keep title, scroll legend and axis captions in separate rows.
 Object.assign(o.legend,{top:35,padding:[0,8],itemGap:12,pageButtonGap:10,itemWidth:12});
 o.legend.formatter=name=>name.replace(/^今日分钟成交额（.*）$/,'今日分钟成交额');
 const axes=Array.isArray(o.yAxis)?o.yAxis:[o.yAxis];
 o.grid.top=105;
 o.xAxis.axisLabel.margin=16;
 if(axes.length===1&&o.xAxis.data[0]?.length===10)o.grid.right=38;
 if(axes.length===3){
  // The cumulative total is already shown immediately above this chart.
  const point=o.series.find(s=>s.markPoint)?.markPoint;
  if(point)point.label.show=false;
  o.title.text=o.title.text.replace('宽基ETF日度净流入与累计净流入','宽基ETF净流入');
  o.grid.top=121;
  o.grid.right=68;
  axes.forEach((axis,i)=>{
   axis.name=['当日净流入\n（亿元）','累计净流入\n（亿元）','上证指数\n（点）'][i];
   axis.nameTextStyle.align='center';
   if(i===2)axis.offset=64;
  });
  delete o.media;
 }else if(axes[1]?.name==='上证指数（点）'){
  axes[1].name='指数（点）';
 }
}
function styleChart(option){
 const p=chartTheme(),swatches={'#d93630':p.red,'#0aa06e':p.green,'#4c7bf3':p.blue,'#e8862e':p.orange,'#f0b429':p.orange,'#7c3aed':p.purple,'#1f2d3d':p.ink,'rgba(255,255,255,.94)':p.surface,'#dfe4eb':p.grid};
 function tint(value){if(!value||typeof value!=='object')return;for(const key of Object.keys(value)){const v=value[key];if(typeof v==='string'&&swatches[v])value[key]=swatches[v];else if(v&&typeof v==='object')tint(v);}}
 tint(option);option.darkMode=p.dark;option.backgroundColor='transparent';option.textStyle={...option.textStyle,color:p.text,fontFamily:'Inter, -apple-system, PingFang SC, Microsoft YaHei, sans-serif'};
 if(option.title)option.title.textStyle={...option.title.textStyle,color:p.text,fontSize:14,fontWeight:600,lineHeight:20};
 if(option.legend)option.legend={...option.legend,left:'center',top:40,orient:'horizontal',padding:[0,16],itemWidth:14,itemHeight:10,itemGap:18,textStyle:{color:p.muted,fontSize:11,lineHeight:18,verticalAlign:'middle'},pageTextStyle:{color:p.muted,fontSize:11,lineHeight:18},pageIconSize:10,pageButtonItemGap:6,pageButtonGap:16,pageIconColor:p.accent,pageIconInactiveColor:p.grid};
 if(option.tooltip)option.tooltip={...option.tooltip,backgroundColor:p.surface,borderColor:p.grid,borderWidth:1,padding:[10,13],textStyle:{color:p.text,fontSize:12},extraCssText:'box-shadow:0 8px 30px rgba(0,0,0,.14);border-radius:10px;'};
 const axis=a=>{if(!a)return;a.axisLabel={...a.axisLabel,color:p.muted,fontSize:11};a.nameTextStyle={...a.nameTextStyle,color:p.muted,fontSize:11};a.axisLine={...a.axisLine,lineStyle:{color:p.axis}};a.axisTick={show:false};a.splitLine={...a.splitLine,lineStyle:{color:p.grid}};};
 for(const a of Array.isArray(option.xAxis)?option.xAxis:[option.xAxis])axis(a);
 for(const [i,a] of (Array.isArray(option.yAxis)?option.yAxis:[option.yAxis]).entries()){axis(a);if(a){a.nameGap??=16;a.nameTextStyle={align:a.position==='right'||i>0?'right':'left',verticalAlign:'bottom',lineHeight:16,...a.nameTextStyle};}}
 for(const z of option.dataZoom||[])if(z.type==='slider'){Object.assign(z,{borderColor:p.grid,backgroundColor:p.soft,fillerColor:p.dark?'rgba(89,216,189,.13)':'rgba(8,127,115,.11)',dataBackground:{lineStyle:{color:p.axis},areaStyle:{color:p.grid}},selectedDataBackground:{lineStyle:{color:p.accent},areaStyle:{color:p.accent,opacity:.14}},handleStyle:{color:p.surface,borderColor:p.accent},moveHandleStyle:{color:p.axis},textStyle:{color:p.muted}});}
 if(compactCharts.matches)compactLayout(option);
 return option;
}
function renderOverview(){
 if(!seed)return;const b=seed.broad,idx=b.dates.map((d,i)=>i).filter(i=>b.dates[i]<=seed.latest_flow_date).at(-1);if(idx===undefined)return;
 const date=b.dates[idx],year=date.slice(0,4),ids=b.dates.map((d,i)=>i).filter(i=>b.dates[i].startsWith(year)&&b.dates[i]<=date),annual=cumulativeWindow(ids.map(i=>b.dates[i]),ids.map(i=>b.total[i])).values.at(-1);
 const put=(id,value,signed=false)=>{const e=$(id);if(!e)return;e.innerHTML=(finite(value)?(signed?sign(value,1):fmt(value,1)):'—')+'<small>亿元</small>';e.className=finite(value)&&signed?(value>0?'positive':value<0?'negative':''):'';};
 put('overviewAmount',live?.amount);put('overviewFlow',b.total[idx],true);put('overviewYear',annual,true);
 $('overviewAmountDate').textContent=live?live.date+' · 20只核心 ETF':'等待当日行情';$('overviewFlowDate').textContent=date+' · 最近完整日';$('overviewYearLabel').textContent=year+'年宽基累计';$('overviewYearDate').textContent='年初至 '+date;
 const expected=b.cats.reduce((n,c)=>n+b.coverage[c].expected[idx],0);$('overviewCoverage').textContent=expected;$('overviewCoverageNote').textContent=b.cats.length+'类宽基指数 · 已上市成员';
}
function base(title,dates,yName='亿元'){
 return {animation:false,title:{text:title,left:8,top:6,padding:0,textStyle:{fontSize:14}},grid:{top:100,left:16,right:16,bottom:54,containLabel:true},legend:{top:40,left:'center',type:'scroll'},tooltip:{trigger:'axis',confine:true,formatter:ps=>[ps[0]?.axisValue,...ps.map(p=>escape(p.seriesName)+'：'+sign(p.value,2))].join('<br>')},xAxis:{type:'category',data:dates,axisLabel:{hideOverlap:true}},yAxis:{type:'value',name:yName,scale:true},dataZoom:[{type:'inside',moveOnMouseMove:false},{type:'slider',height:16,bottom:12}],series:[]};
}
const chartQueue=createChartQueue({
 elements:chartElements,paused:true,priorityId:'chart',
 onVisible:id=>resizeChart(charts[id]),
 onError:(id)=>{showChartError($(id),'图表暂不可用');console.error(id+'暂不可用');},
 render(id,option,resetZoom){
  const e=$(id),previous=charts[id]?.getOption()?.dataZoom;
  if(!charts[id]){e.setAttribute('aria-busy','false');e.replaceChildren();charts[id]=echarts.init(e);}
  const c=charts[id];if(c.getWidth()!==e.clientWidth||c.getHeight()!==e.clientHeight)c.resize();
  if(previous&&option.dataZoom&&!resetZoom)option.dataZoom.forEach((z,i)=>{if(previous[i]){z.start=previous[i].start;z.end=previous[i].end;}});
  c.setOption(styleChart(option),{notMerge:true});
 }
});
loadChartEngine().then(()=>{
 chartQueue.start();
 const brush=document.createElement('script');brush.src='/assets/brush.js';document.head.append(brush);
},()=>chartElements.forEach(element=>showChartError(element,'图表组件加载失败')));
function draw(id,option){chartQueue.set(id,option,id==='chartBroad'&&broadResetZoom);}

function line(name,data,color,axis=0,dashed=false){return {name,type:'line',data,yAxisIndex:axis,connectNulls:false,showSymbol:false,lineStyle:{width:1.8,color,type:dashed?'dashed':'solid'},itemStyle:{color}};}
function bars(name,data,color=colors.blue){return {name,type:'bar',itemStyle:{color:color==='flow'?colors.red:color},data:data.map(v=>({value:v,itemStyle:{color:color==='flow'?(v<0?colors.green:colors.red):color}}))};}
function addIndex(o,idx){o.yAxis=[{type:'value',name:'亿元',scale:true},{type:'value',name:'上证指数（点）',scale:true,splitLine:{show:false}}];o.series.push(line('上证综指',idx,colors.orange,1));return o;}
function flowRows(){return seed.history.dates.map((d,i)=>({date:d,amount:seed.history.amount[i],flow:seed.history.netflow[i],idx:seed.history.idx[i]})).filter(r=>finite(r.flow));}
function supportRows(){return flowRows().filter(r=>r.flow>100&&!(r.date>='2024-09-24'&&r.date<='2024-10-18')&&!(r.date>='2026-01-14'&&r.date<='2026-01-30'));}
function renderDaily(includeBroad=true){
 const h=seed.history, volumeDays=h.dates.map((d,i)=>({date:d,amount:h.amount[i],idx:h.idx[i]})).filter(r=>finite(r.amount));
 let o=base('20只ETF日度成交额与上证综指',volumeDays.map(r=>r.date));o.series=[bars('成交额合计',volumeDays.map(r=>r.amount))];draw('chartDAmt',addIndex(o,volumeDays.map(r=>r.idx)));
 const fs=flowRows();o=base('20只ETF日度净申购估算与上证综指',fs.map(r=>r.date));o.series=[bars('净申购估算',fs.map(r=>r.flow),'flow')];draw('chartDNf',addIndex(o,fs.map(r=>r.idx)));
 const last=fs.at(-1);tag('tagNf',last?'最新净申购估算 '+last.date+'：'+sign(last.flow,1)+'亿':'日度份额与净值待发布',last?'':'warn');
 $('dailyRange').textContent=last?'资金数据：'+fs[0].date+' 至 '+last.date+'；采用当前20只篮子回溯。':'资金数据待发布';
 safely('放量信号',renderSignals);safely('分钟对比',renderCases);
 if(includeBroad)safely('宽基资金',renderBroad);
 safely('市场概览',renderOverview);
}
function renderSignals(){
 const fs=flowRows(), recent=fs.slice(-3), support=supportRows(), selected=new Map(support.map(r=>[r.date,r]));recent.forEach(r=>selected.set(r.date,r));
 const rows=[...selected.values()].sort((a,b)=>a.date.localeCompare(b.date));
 if(live&&finite(live.amount)&&!selected.has(live.date))rows.push({date:live.date,amount:live.amount,flow:null});
 for(const [id,key,title,color] of [['chartAmt','amount','放量日与近期交易日 · 成交额',colors.blue],['chartNf','flow','放量日与近期交易日 · 净申购估算',colors.red]]){
  const o=base(title,rows.map(r=>r.date));o.series=[{name:key==='flow'?'净申购估算':'成交额',type:'bar',itemStyle:{color},data:rows.map(r=>({value:r[key],itemStyle:{color:recent.some(x=>x.date===r.date)||r.date===live?.date?'#f0b429':color}}))}];
  // Keep both charts on the same dates. A missing observation has no bar.
  const format=o.tooltip.formatter;
  o.tooltip.formatter=ps=>finite(ps[0]?.value)?format(ps):'';
  draw(id,o);
 }
 tag('tagAmt',live?'成交额 '+live.date+'：'+fmt(live.amount,1)+'亿':'正在获取实时成交额',live?'live':'');
}
function renderCases(){
 const today=cst().slice(0,10),current=live?.date===today;
 const minuteValues=new Map(current?live.slots.map((t,i)=>[t,live.coverage[i]===20&&t<=live.last_complete_minute&&finite(live.bars[i])?live.bars[i]:null]):[]);
 const todayBars=seed.minute_slots.map(t=>minuteValues.get(t)??null),hasToday=todayBars.some(finite);
 tag('tagCaseLive',seed.demo?'演示分钟样本 '+today+' ｜ 固定演示样本':hasToday?'今日 '+today+' ｜ 分钟成交额截至 '+live.last_complete_minute+' ｜ 20/20只 ｜ 盘中每60秒刷新':'今日 '+today+' 分钟行情待更新'+(live?' ｜ 最近行情 '+live.date:''),hasToday?'ok':'warn');
 const flows=Object.fromEntries(flowRows().map(r=>[r.date,r.flow]));
 const entries=Object.entries(seed.minutes).filter(([d,m])=>d<today&&finite(flows[d])&&!m.quality&&m.bars?.every(finite));
 const eventDates=new Set(supportRows().map(r=>r.date)),sup=entries.filter(([d])=>eventDates.has(d)),normal=entries.filter(([d])=>!eventDates.has(d)&&flows[d]<=100);
 const avg=entries=>seed.minute_slots.map((_,i)=>entries.length?entries.reduce((s,[,m])=>s+m.bars[i],0)/entries.length:null);
 const cases=seed.minute_profile?.cases;
 const s=cases?.event??avg(sup),n=cases?.normal??avg(normal);
 for(const [id,title,a,bc] of [['chartTypCase','放量案例日 · 重点ETF分钟成交额',s,colors.red],['chartTypNorm','常态交易日 · 重点ETF分钟成交额',n,colors.blue]]){
  const o=base(title,seed.minute_slots,'亿元/分钟'),event=id==='chartTypCase';
  o.xAxis.axisLabel.interval=14;
  o.yAxis={type:'value',name:'亿元/分钟',min:0,max:v=>Math.max(15,Math.ceil(v.max/3)*3),nameTextStyle:{align:'left'}};
  o.series=[bars(event?'历史放量日均值':'历史常态日均值',a,bc)];
  if(event){
   const excess=cumulativeExcess(s,n);
   o.yAxis=[o.yAxis,{type:'value',name:'较常态日多成交（亿元）',position:'right',min:v=>Math.min(0,Math.floor(v.min/50)*50),max:v=>Math.max(250,Math.ceil(v.max/50)*50),splitLine:{show:false},nameTextStyle:{align:'right'}}];
   o.series.push(line('较常态日多成交',excess,colors.orange,1));
  }
  if(hasToday)o.series.push({...line('今日分钟成交额（'+today+'）',todayBars,'#7c3aed'),lineStyle:{width:2.4,color:'#7c3aed'},z:5});
  o.tooltip.formatter=ps=>[ps[0]?.axisValue,...ps.map(p=>escape(p.seriesName)+'：'+fmt(p.value,2)+(p.seriesName==='较常态日多成交'?' 亿元':' 亿/分钟'))].join('<br>');
  draw(id,o);
 }
 const sampleDates=[...sup,...normal].map(([d])=>d).sort();
 const first=cases?.first??sampleDates[0],last=cases?.last??sampleDates.at(-1);
 $('caseRange').textContent='历史样本'+(first?' '+first+' 至 '+last:'待补齐')+'：放量日 '+(cases?.eventCount??sup.length)+' 日（净申购估算>100亿）；常态日 '+(cases?.normalCount??normal.length)+' 日（≤100亿）。样本仅含完整分钟与资金数据，今日不纳入历史均值。紫线为今日分钟成交额，使用左轴；尚未发生或数据不完整的分钟留空。';
}
function renderBroad(){
 const b=seed.broad,through=seed.flow_checked_through ?? seed.latest_flow_date;
 const available=b.dates.map((d,i)=>i).filter(i=>b.dates[i]<=through);
 if(!available.length)return;
 const first=b.dates[available[0]],lastDate=b.dates[available.at(-1)];
 if(!broadRangeInitialized){broadRangeInitialized=true;broadSelection=null;}
 const years=[...new Set(available.map(i=>b.dates[i].slice(0,4)))];
 $('broadYears').innerHTML=years.map(y=>'<button type="button" data-year="'+y+'">'+y+'年</button>').join('');
 for(const button of $('broadYears').querySelectorAll('button'))button.addEventListener('click',()=>{const ds=available.map(i=>b.dates[i]).filter(d=>d.startsWith(button.dataset.year));broadSelection={start:ds[0],end:ds.at(-1)};broadResetZoom=true;renderBroad();});
 const from=broadSelection?.start||first,to=broadSelection?.end||lastDate;
 for(const id of ['broadStart','broadEnd']){$(id).min=first;$(id).max=lastDate;}
 $('broadStart').value=from;$('broadEnd').value=to;
 if(from>to){$('broadCumulativeNote').textContent='起始日期不能晚于结束日期。';return;}
 const ids=available.filter(i=>b.dates[i]>=from&&b.dates[i]<=to),dates=ids.map(i=>b.dates[i]);
 const coverage=cumulativeWindow(dates,ids.map(i=>b.total[i]));
 $('broadCoverage').innerHTML=[['统计区间',dates.length?dates[0]+' — '+dates.at(-1):'无交易日'],['交易日',dates.length+'天'],['数据完整',coverage.completeDays+'天'],['数据不完整',coverage.missingDays+'天']].map(([name,value])=>'<div><span>'+name+'</span><strong>'+value+'</strong></div>').join('');
 const early=first>'2026-01-05'?'本图累计区间从'+first+'开始。':'';
 const cumulativeLast=coverage.cumulativeThrough?coverage.values[dates.indexOf(coverage.cumulativeThrough)]:null;
 const prefix=!dates.length?'所选区间无可用交易日。':coverage.missingDays?(coverage.cumulativeThrough?'累计仅计算至'+coverage.cumulativeThrough+'：'+sign(cumulativeLast,1)+'亿元；'+coverage.firstMissingDate+'起存在缺口，后续累计停止。':'区间首日数据不完整，无法计算本区间累计。'):'区间累计自首个交易日起计算，截至'+coverage.cumulativeThrough+'：'+sign(cumulativeLast,1)+'亿元。';
 $('broadCumulativeNote').textContent=prefix+(coverage.missingDays?' 缺失日不补零、不跳过续接。':'')+early;
 $('broadCumulativeNote').className='coverage-note'+(coverage.missingDays||early?' has-gaps':'');
 const o=base(from===first&&to===lastDate?first.slice(0,4)+'年以来 宽基ETF日度净流入与累计净流入':from.slice(0,4)===to.slice(0,4)?from.slice(0,4)+'年 · 宽基ETF日度净流入与累计净流入':'所选区间 · 宽基ETF日度净流入与累计净流入',dates);o.legend={...o.legend,itemWidth:12,itemHeight:10,data:['累计净流入','上证指数',...b.cats,...(coverage.missingDays?['数据不完整']:[])]};o.grid.right=90;o.yAxis=[{type:'value',name:'当日净流入（亿元）',scale:true,nameTextStyle:{align:'left'}},{type:'value',name:'累计净流入（亿元）',scale:true,position:'right',splitLine:{show:false},nameTextStyle:{align:'right'}},{type:'value',name:'上证指数（点）',scale:true,position:'right',offset:76,nameLocation:'end',nameRotate:0,nameGap:16,nameTextStyle:{align:'left',verticalAlign:'bottom'},splitLine:{show:false}}];
 // On narrow plots the two flow labels otherwise extend into the same gap.
 const compactNames=['当日净流入\n（亿元）','累计净流入\n（亿元）','上证指数\n（点）'];
 o.media=[
  {query:{maxWidth:420},option:{
   title:{text:o.title.text.replace('宽基ETF日度净流入与累计净流入','宽基ETF净流入')},
   grid:{top:110,right:68},
   yAxis:compactNames.map((name,i)=>({name,offset:i===2?58:0,nameTextStyle:{align:'center'}}))
  }},
  {option:{title:{text:o.title.text},grid:{top:o.grid.top,right:o.grid.right},yAxis:o.yAxis.map(axis=>({name:axis.name,offset:axis.offset||0,nameTextStyle:{align:axis.nameTextStyle.align}}))}}
 ];
 o.series=b.cats.map((c,i)=>({name:c,type:'bar',stack:'broad',data:ids.map(j=>b.series[c][j]),itemStyle:{color:chartTheme().categories[i]}}));
 const cumulativeLine=line('累计净流入',coverage.values,'#1f2d3d',1);
 if(coverage.cumulativeThrough)cumulativeLine.markPoint={symbol:'circle',symbolSize:6,label:{show:true,position:coverage.cumulativeThrough===dates.at(-1)?'left':'top',distance:8,formatter:coverage.cumulativeThrough+'\n累计 '+sign(cumulativeLast,1)+'亿元',fontSize:11,color:'#1f2d3d',backgroundColor:'rgba(255,255,255,.94)',padding:[4,6],borderColor:'#dfe4eb',borderWidth:1},data:[{coord:[coverage.cumulativeThrough,cumulativeLast]}]};
 const indexByDate=new Map(seed.history.dates.map((d,i)=>[d,seed.history.idx[i]]));
 const indexValues=dates.map(d=>indexByDate.get(d)??null),indexDates=dates.filter((d,i)=>finite(indexValues[i]));
 $('broadIndexNote').textContent='橙色虚线：上证指数日收盘价（点，最右轴）'+(indexDates.length?'；'+indexDates[0]+' 至 '+indexDates.at(-1):'；所选区间暂无指数数据')+(indexDates.length<dates.length?'，缺失日期留空。':'。');
 o.series.push(cumulativeLine,{...line('上证指数',indexValues,colors.orange,2,true),z:4});
 if(coverage.missingDays)o.series.push({name:'数据不完整',type:'scatter',data:ids.map(i=>finite(b.total[i])?null:0),symbol:'diamond',symbolSize:7,itemStyle:{color:'#bd7c19'},z:5});
 o.tooltip.formatter=ps=>{const ix=ids[ps[0]?.dataIndex],out=[ps[0]?.axisValue];for(const p of ps){if(p.seriesType==='bar'){const c=b.coverage[p.seriesName];out.push(escape(p.seriesName)+'：'+sign(p.value,2)+'亿（'+c.valid[ix]+'/'+c.expected[ix]+'只）');}else if(p.seriesType==='scatter')out.push('当日分类数据不完整，详见日期说明');else if(p.seriesName==='上证指数')out.push('上证指数：'+fmt(p.value,2)+'点');else out.push('累计净流入：'+sign(p.value,1)+'亿');}return out.join('<br>');};draw('chartBroad',o);broadResetZoom=false;
 const latest=available.at(-1),valid=b.cats.reduce((s,c)=>s+b.coverage[c].valid[latest],0),expected=b.cats.reduce((s,c)=>s+b.coverage[c].expected[latest],0);
 tag('tagBroad',b.dates[latest]+' ｜ 已上市成员有效数据 '+valid+'/'+expected+'只',valid===expected?'ok':'warn');
 const rows=ids.slice(-22).reverse(),cols=['合计',...b.cats],val=(i,c)=>c==='合计'?b.total[i]:b.series[c][i],max=Object.fromEntries(cols.map(c=>[c,Math.max(1,...rows.map(i=>Math.abs(val(i,c)||0)))]));
 $('broadTableTitle').textContent='分类净流入 · 最近'+rows.length+'个交易日（亿元）';
 const dayCoverage=(i,field)=>b.cats.reduce((sum,c)=>sum+b.coverage[c][field][i],0);
 $('broadTable').innerHTML='<thead><tr><th>日期</th><th>有效/应有</th>'+cols.map(c=>'<th class="num">'+escape(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(i=>'<tr><td>'+b.dates[i]+'</td><td>'+dayCoverage(i,'valid')+'/'+dayCoverage(i,'expected')+'</td>'+cols.map(c=>{const v=val(i,c),a=finite(v)?(.06+.5*Math.min(1,Math.abs(v)/max[c])):0,style=finite(v)&&v!==0?'background:rgba('+(v>0?'217,54,48,':'10,160,110,')+a+');':'';return '<td class="num" style="'+style+'">'+sign(v,c==='合计'?1:2)+'</td>';}).join('')+'</tr>').join('')+'</tbody>';
 $('broadGapReport').hidden=coverage.missingDays===0;
 $('broadGapSummary').textContent='查看'+coverage.missingDays+'个不完整交易日与原因';
 const gapRows=coverage.missingDates.flatMap(d=>{const issues=b.issues?.[d];return issues?.length?issues.map(v=>({date:d,...v})):[{date:d,symbol:'--',name:'--',bucket:'--',reasons:['source_missing']}];});
 $('broadGapTable').innerHTML='<thead><tr><th>日期</th><th>基金</th><th>类别</th><th>原因</th></tr></thead><tbody>'+gapRows.map(r=>'<tr><td>'+r.date+'</td><td>'+escape(r.symbol+' '+r.name)+'</td><td>'+escape(r.bucket)+'</td><td>'+escape(r.reasons.map(v=>FLOW_ISSUE_LABELS[v]||'记录需核对').join('；'))+'</td></tr>').join('')+'</tbody>';
}
function setBroadRange(){broadResetZoom=true;broadSelection={start:$('broadStart').value,end:$('broadEnd').value};renderBroad();}
function renderMinute(){
 if(!live)return;
 let o=base('20只ETF分钟成交额与上证综指',live.slots,'亿元/分钟');
 o.grid.top=83;
 o.legend.top=31;
 o.series=[bars('分钟成交额合计',live.bars)];
 o=addIndex(o,live.closes);
 o.yAxis[0].name='亿元/分钟';
 if(live.pre_close)o.series[1].markLine={silent:true,symbol:['none','none'],data:[{yAxis:live.pre_close}],label:{position:'insideEndTop',formatter:'昨收 '+fmt(live.pre_close)},lineStyle:{type:'dashed',color:'#999'}};
 draw('chart',o);
 const total=live.table.every(r=>finite(r.amount))?live.table.reduce((s,r)=>s+r.amount,0):null,max=Math.max(1,...live.table.map(r=>r.amount||0)),absMax=Math.max(0,...live.table.filter(r=>finite(r.pct)).map(r=>Math.abs(r.pct)));
 $('etfTable').innerHTML=[...live.table].sort((a,b)=>(b.amount||0)-(a.amount||0)).map(r=>{
  const pctStyle=finite(r.pct)&&absMax?'background:rgba('+(r.pct>0?'217,54,48':r.pct<0?'10,160,110':'120,130,145')+','+(.10+.58*Math.min(1,Math.abs(r.pct)/absMax)).toFixed(3)+');':'';
  return '<tr><td>'+r.code+'</td><td>'+escape(r.name)+'</td><td class="num amt-cell"><span class="amt-bg" style="width:'+Math.max(0,(r.amount||0)/max*100).toFixed(1)+'%"></span><span class="amt-val">'+fmt(r.amount)+'</span></td><td class="num">'+(finite(r.amount)&&total?fmt(r.amount/total*100,1)+'%':'--')+'</td><td class="num pct-cell" style="'+pctStyle+'">'+(finite(r.pct)?sign(r.pct)+'%':'--')+'</td></tr>';
 }).join('');
 if(seed)renderCum();
}
function renderLiveStatus(){
 tag('tagDate',live.date+' 分时');
 const complete=live.coverage.includes(20);
 if(live.cache?.stale&&live.cache?.last_error)tag('tagUpdate','云端采集暂缓；行情保留至 '+live.date+' '+(live.last_complete_minute||'--'),'warn');
 else if(live.warnings?.length)tag('tagUpdate','部分行情暂缺；保留已成功取得的数据，其他图表正常展示','warn');
 else tag('tagUpdate','行情截至 '+(live.last_complete_minute||'--')+' ｜ '+(complete?'20/20只':'数据补齐中')+' ｜ 更新 '+new Date(live.fetched_at).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai'}),complete?'ok':'warn');
}
function renderRadar(){if(radar&&live)safely('异动雷达',()=>radar.render(seed,live));}
function renderCum(){
 const desired=[...new Set([...seed.calendar,...(live?.trading_dates||[])])].filter(d=>d<(live?.date||cst().slice(0,10))).sort().slice(-20);
 const recent=desired.map(d=>[d,seed.minutes[d]]).filter(([,m])=>m&&!m.quality&&m.cumulative.every(finite));
 const projected=(live?.minute_profile??seed.minute_profile)?.average;
 const average=projected?.values??seed.minute_slots.map((_,i)=>recent.length?recent.reduce((s,[,m])=>s+m.cumulative[i],0)/recent.length:null);
 const o=base('20只ETF分钟累计成交额',seed.minute_slots);o.yAxis.min=0;o.series=[];
 if(live)o.series.push(line(live.date===cst().slice(0,10)?'今日':live.date,live.cumulative,colors.red));
 if(picked&&seed.minutes[picked])o.series.push(line(picked,seed.minutes[picked].cumulative,colors.orange));
 o.series.push(line('近'+(projected?.count??recent.length)+'个完整交易日均值',average,colors.blue,0,true));draw('chartCum',o);
}
function historyIndex(date){
 const h=seed.history;let i=h.dates.indexOf(date);if(i>=0)return i;i=h.dates.findIndex(d=>d>date);if(i<0)i=h.dates.length;
 h.dates.splice(i,0,date);for(const k of ['amount','idx','netflow'])h[k].splice(i,0,null);h.flow_coverage.splice(i,0,0);h.flow_expected.splice(i,0,20);return i;
}
function mergeLiveHistory(){
 if(!live)return;const h=seed.history,i=historyIndex(live.date),index=live.closes.filter(finite).at(-1)??null;
 h.amount[i]=live.amount;h.idx[i]=index;
 if(seed.demo&&live.bars.every(finite))seed.minutes[live.date]={bars:live.bars,cumulative:live.cumulative};
}
function feedReader(path, label, anchor, apply) {
 let pending=false, notice;
 return async function read(retries=2) {
  if(pending)return;
  pending=true;
  try {
   for(let attempt=0;;attempt++){
    try {
     const data=await get(path);
     apply(data);
     window.__ETF_APP_READY=true;
     notice?.remove(); notice=null;
     return;
    } catch {
     if(!notice){
      notice=document.createElement('span');
      notice.className='tag warn';
      notice.dataset.feed=path;
      notice.setAttribute('role','status');
      anchor.after(notice);
     }
     const date=path==='/api/board'?seed?.latest_market_date:live?.date;
     const kept=date?'，显示 '+date+(path==='/api/live'&&live.last_complete_minute?' '+live.last_complete_minute:''):'';
     if(attempt>=retries){
      notice.textContent=label+'暂不可用'+kept+' ';
      const button=document.createElement('button');
      button.type='button'; button.textContent='重试';
      button.setAttribute('aria-label','重试'+label);
      button.onclick=()=>read();
      notice.append(button);
      return;
     }
     notice.textContent=label+'正在重试'+kept;
     await new Promise(resolve=>setTimeout(resolve,[2000,5000][attempt]));
    }
   }
  } finally {pending=false;}
 };
}
function acceptLive(next) {
 if(hasNewLiveSnapshot(next,live)){
  live=combineLive(next,live);
  save(liveKey,live);
  safely('实时图表',renderMinute);
  if(seed){
   safely('当日记录',mergeLiveHistory);
   safely('日度图表',()=>renderDaily(live.date<=seed.latest_flow_date));
   renderRadar();
  }else if($('overviewAmount')){
   $('overviewAmount').innerHTML=fmt(live.amount,1)+'<small>亿元</small>';
   $('overviewAmountDate').textContent=live.date+' · 20只核心 ETF';
  }
 }else if(next.date===live.date && next.fetched_at===live.fetched_at)live.cache=next.cache;
 renderLiveStatus();
}
function tradingNow(){
 const hm=cst().slice(11,16),day=new Date(Date.now()+8*3600000).getUTCDay();
 return day>0&&day<6&&((hm>='09:15'&&hm<='11:35')||(hm>='12:55'&&hm<='15:10'));
}
function tick(){
 if(document.hidden)return;const trading=tradingNow();remaining=Math.min(remaining,trading?60:300)-1;
 tag('tagCountdown',(trading?'盘中':'非交易时段')+' · '+Math.max(0,remaining)+'秒后读取缓存');
 if(remaining<=0){remaining=trading?60:300;
  readLive(0);
  if(!seed)readBoard(0);
  else get('/api/health').then(h=>{if(h.history_built_at>seed.built_at)readBoard(0);}).catch(()=>{});
 }
}
function setArchiveDates(){
 const dates=(seed.minute_dates??Object.keys(seed.minutes)).slice().sort().reverse();
 if($('cumDate').options.length===1&&!picked)picked=dates[0]??'';
 if(picked&&!dates.includes(picked))picked='';
 $('cumDate').replaceChildren(new Option('不对比历史日期',''),...dates.map(date=>new Option(date,date)));
 $('cumDate').value=picked;
}
let archiveRequest;
async function readArchiveDate(){
 const date=picked, snapshot=seed, select=$('cumDate');
 if(archiveRequest?.date===date&&archiveRequest.snapshot===snapshot)return;
 const request={date,snapshot};
 archiveRequest=request;
 const current=()=>archiveRequest===request&&picked===date&&seed===snapshot;
 select.removeAttribute('aria-busy');
 tag('tagCumRead','');
 if(!date||snapshot.minutes[date]){
  archiveRequest=null;
  return;
 }
 select.setAttribute('aria-busy','true');
 try{
  for(const delay of [0,600,1600]){
   if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
   if(!current())return;
   tag('tagCumRead',delay?'正在重试 '+date:'正在读取 '+date+'…');
   let row;
   try{
    const response=await fetch('/api/cumulative?date='+encodeURIComponent(date),{signal:AbortSignal.timeout(6000)});
    if(!response.ok)continue;
    row=await response.json();
    if((document.documentElement.dataset.dataMode==='demo'?row.provider!=='Demo':!['FTShare','FTShare+PublicSources'].includes(row.provider))||row.date!==date||
       !Array.isArray(row.cumulative)||row.cumulative.length!==snapshot.minute_slots.length)continue;
   }catch{continue}
   if(!current())return;
   snapshot.minutes[date]=row;
   tag('tagCumRead','');
   renderCum();
   return;
  }
  if(!current())return;
  tag('tagCumRead',date+' 对比数据暂不可用 ','warn');
  const retry=document.createElement('button');
  retry.type='button';
  retry.textContent='重试';
  retry.onclick=readArchiveDate;
  $('tagCumRead').append(retry);
 }finally{
  if(current()){
   select.removeAttribute('aria-busy');
   archiveRequest=null;
  }
 }
}
function applyBoard(next){
 save(boardKey,next);
 seed={...next,minutes:next.minutes??{}};
 if(live)mergeLiveHistory();
 setArchiveDates();renderDaily();renderCum();renderRadar();readArchiveDate();
}
compactCharts.addEventListener('change',()=>{if(seed)renderDaily();if(live)renderMinute();else if(seed)renderCum();});
window.addEventListener('ftshare:theme-change',()=>{if(seed)safely('主题切换',renderDaily);if(live)safely('实时图表',renderMinute);else if(seed)safely('累计图表',renderCum);});
function initializeBoard(next){
 seed={...next,minutes:next.minutes??{}};
 const sourceDescription=seed.demo?'演示数据：程序生成的行情与资金样本。':'数据服务：FtShare。净申赎估算按交易日期对齐，缺失日期及原因可展开查看。';
 document.querySelectorAll('.part footer').forEach(e=>e.textContent=sourceDescription);
 const sourceNote=document.querySelector('#sourcePolicy');if(sourceNote)sourceNote.textContent=seed.demo?'离线生成的固定样本，不调用FtShare；上方接口说明用于真实数据接入。':'行情由云端统一采集，访客只读取共享缓存；日度数据按后台计划归档，成员及分类使用配置快照。';
 if(!$('etfTable').innerHTML)$('etfTable').innerHTML=seed.universe.filter(f=>f.is_core_basket).map(f=>'<tr><td>'+escape(f.symbol.slice(0,6))+'</td><td>'+escape(f.name)+'</td><td class="num">--</td><td class="num">--</td><td class="num">--</td></tr>').join('');
 $('universeText').textContent='宽基分类：'+(seed.fund_count??seed.universe.length)+'只ETF，按当前跟踪指数分组回溯（含增强ETF），从上市日起纳入。累计遇缺失日停止，日期与原因可展开查看。';
 $('broadStart').addEventListener('change',setBroadRange);$('broadEnd').addEventListener('change',setBroadRange);
 $('broadAll').addEventListener('click',()=>{broadResetZoom=true;broadSelection=null;renderBroad();});
 $('broadRecent').addEventListener('click',()=>{const b=seed.broad,ids=b.dates.map((d,i)=>i).filter(i=>b.dates[i]<=(seed.flow_checked_through ?? seed.latest_flow_date)&&b.dates[i]>=$('broadStart').value&&b.dates[i]<=$('broadEnd').value);const range=cumulativeWindow(ids.map(i=>b.dates[i]),ids.map(i=>b.total[i])).lastCompleteRange;if(range){broadResetZoom=true;broadSelection=range;renderBroad();}});
 if(live){mergeLiveHistory();renderRadar();}
 safely('历史图表',renderDaily);
 setArchiveDates();
 if(live)safely('已保存行情',renderMinute);else renderCum();
 readArchiveDate();
 $('cumDate').addEventListener('change',()=>{picked=$('cumDate').value;$('cumDate').removeAttribute('aria-busy');tag('tagCumRead','');renderCum();readArchiveDate();});
}
function receiveBoard(next){
 if(!seed){initializeBoard(next);save(boardKey,next);}
 else if(next.built_at>seed.built_at && next.latest_market_date>=seed.latest_market_date && next.latest_flow_date>=seed.latest_flow_date)applyBoard(next);
}
const cached=saved(boardKey);
if(cached?.history && cached?.broad && (cached.demo || cached.presentation===2))safely('已保存日频',()=>initializeBoard(cached));
const lastLive=saved(liveKey);
if(lastLive?.provider===(document.documentElement.dataset.dataMode==='demo'?'Demo':'FTShare') && lastLive.slots?.length && (!seed || lastLive.slots.length===seed.minute_slots.length)){
 safely('已保存行情',()=>acceptLive(lastLive));
}
const boardAnchor=document.querySelector('.overview') || $('tagDate');
const readBoard=feedReader('/api/board','日频数据',boardAnchor,receiveBoard);
const readLive=feedReader('/api/live','分时行情',$('tagUpdate'),acceptLive);
function resizeChart(chart){
 if(!chart)return;
 const el=chart.getDom();
 if(el.clientWidth&&el.clientHeight&&(chart.getWidth()!==el.clientWidth||chart.getHeight()!==el.clientHeight))chart.resize();
}
let resizeTimer;
window.addEventListener('resize',()=>{
 clearTimeout(resizeTimer);
 resizeTimer=setTimeout(()=>{
  Object.values(charts).forEach(resizeChart);
  chartQueue.refresh();
 },120);
});
window.addEventListener('pageshow',event=>{
 if(event.persisted&&seed){
  chartQueue.refresh();
  if(picked&&!seed.minutes[picked])readArchiveDate();
 }
});
await Promise.all([readBoard(),readLive()]);
window.__ETF_APP_READY=Boolean(seed||live);
remaining=tradingNow()?60:300;
if(document.documentElement.dataset.dataMode!=='demo')setInterval(tick,1000);
else tag('tagCountdown','离线演示 · 固定样本');
})();
