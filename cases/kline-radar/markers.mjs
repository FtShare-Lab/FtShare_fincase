// FtShare's annotated PNG has no numeric anchors. Decode only the known plot
// layout, and require the candles themselves to corroborate the transform.
const regionWidth=3200;
const bodyUp=0xd62728, bodyDown=0x2ca02c;
const dots={bullish:0xdc2626,bearish:0x059669};

function pixelsOf(image){
 const canvas=document.createElement('canvas');
 canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 ctx.drawImage(image,0,0);
 const rgb=ctx.getImageData(0,0,regionWidth,canvas.height).data;
 canvas.width=canvas.height=0;
 return (x,y)=>{
  const i=(y*regionWidth+x)*4;
  return (rgb[i]<<16)|(rgb[i+1]<<8)|rgb[i+2];
 };
}

// A filled circle has a broad central area and rounded corners. Text or a
// nearby candle of similar colour must not pass this test.
function circlesAt(pixel,x,ink){
 const found=[];
 for(let y=10;y<1430;y++){
  if(pixel(x,y)!==ink||pixel(x-5,y)!==ink||pixel(x+5,y)!==ink)continue;
  let top=y,bottom=y;
  while(top>0&&pixel(x,top-1)===ink)top--;
  while(bottom<1439&&pixel(x,bottom+1)===ink)bottom++;
  if(bottom-top<12||bottom-top>17)continue;
  const cy=(top+bottom)/2;
  let area=0;
  for(let row=top;row<=bottom;row++)for(let col=x-9;col<=x+9;col++){
   if(pixel(col,row)===ink)area++;
  }
  if(area>=143&&area<=204)found.push(cy+.5);
  y=bottom;
 }
 return found;
}
// A five-session source may have fewer candles during a suspension. Find
// its horizontal grid and fit a price axis using open/close body edges.
function calibrate(rows,pixel,n){
 const bars=rows.slice(-n),step=regionWidth/(n+1);
 const px=idx=>Math.floor((idx+1)*step);
 const edges=[];
 let tested=0;
 for(const [i,r] of bars.entries()){
  if(r.o===r.c)continue;
  tested++;
  const color=r.o<r.c?bodyUp:bodyDown;
  const x=px(i)-Math.round(step*.25);
  let top=1440,bottom=-1;
  for(let y=0;y<1440;y++)if(pixel(x,y)===color){
   top=Math.min(top,y);
   bottom=y;
  }
  if(bottom>=top)edges.push([Math.max(r.o,r.c),top],[Math.min(r.o,r.c),bottom+1]);
 }
 if(tested<10||edges.length<tested*1.8||tested<n*.2)return;
 const fit=points=>{
  const size=points.length;
  const cx=points.reduce((s,p)=>s+p[0],0)/size;
  const cy=points.reduce((s,p)=>s+p[1],0)/size;
  let num=0,den=0;
  for(const [v,y] of points){num+=(v-cx)*(y-cy);den+=(v-cx)**2}
  if(!den||num>=0)return;
  return v=>cy+num/den*(v-cx);
 };
 let py=fit(edges);
 if(!py)return;
 const clean=edges.filter(([v,y])=>Math.abs(py(v)-y)<4);
 if(clean.length<tested*1.76)return;
 py=fit(clean);
 if(!py)return;
 const matched=edges.filter(([v,y])=>Math.abs(py(v)-y)<1.7).length/2;
 const hi=py(Math.max(...bars.map(r=>r.h))),lo=py(Math.min(...bars.map(r=>r.l)));
 if(matched<tested*.88||hi<0||lo>1440||lo-hi<500||Math.abs(hi+lo-1440)>5)return;
 return {bars,px,py,matched,tested};
}

export function extract(image,rows,record,others=[]){
 const fail=reason=>({points:[],reason});
 if(image.naturalHeight!==1440||image.naturalWidth<regionWidth||image.naturalWidth>5000)return fail('layout');
 if(!Object.hasOwn(dots,record.direction)||!rows.length)return fail('history');
 if(rows.at(-1).t.slice(0,10)!==record.date||rows.at(-1).end!=='15:00')return fail('history');
 const pixel=pixelsOf(image);
 let grid;
 for(const n of [80,64,48,32,16]){
  if(rows.length<n)continue;
  grid=calibrate(rows,pixel,n);
  if(grid)break;
 }
 if(!grid)return fail('scale');
 const {bars,px,py,matched,tested}=grid;
 const points=[];
 let ambiguous=false,missed=0;
 for(const [i,r] of bars.entries()){
  if(r.t<record.start_time||r.t>record.end_time)continue;
  const ys=circlesAt(pixel,px(i),dots[record.direction]);
  if(!ys.length)continue;
  if(others.some(o=>o!==record&&o.direction===record.direction&&r.t>=o.start_time&&r.t<=o.end_time)){
   ambiguous=true;continue;
  }
  for(const y of ys){
   const prices=[...new Set([r.h,r.l,r.c,r.o])].filter(price=>Math.abs(py(price)-y)<1.6);
   if(prices.length!==1){missed++;continue}
   const v=prices[0];
   points.push({sourceX:px(i),sourceY:y,t:r.t,value:v,bar:i,high:v===r.h,low:v===r.l,close:v===r.c});
  }
 }
 return {points,ambiguous,missed,matched,tested,grid:{
  count:bars.length,zero:py(0),unit:py(1)-py(0)
 }};
}

// Labels are local descriptions of the points, never OCR or new signals.
export function describe(result,record){
 const points=result.points.map(p=>({...p,label:p.high&&!p.low?'高点':p.low&&!p.high?'低点':p.close?'收盘':'开盘'}));
 if(!points.length)return {...result,points};
 const kind=record.pattern;
 const last=points.at(-1);
 if(result.ambiguous||result.missed||points.length<3)return {...result,points};
 if(kind==='双重顶'||kind==='W底'){
  const top=kind==='双重顶';
  const isPeak=p=>top?p.high:p.low;
  const isNeck=p=>top?p.low:p.high;
  const value=p=>top?p.value:-p.value;
  for(let i=1;i<points.length-1;i++){
   const neck=points[i];
   if(!isNeck(neck))continue;
   const earlier=points.slice(0,i).filter(isPeak);
   const first=earlier.sort((a,b)=>value(b)-value(a))[0];
   const second=points.slice(i+1).find(p=>isPeak(p)&&value(p)>value(neck));
   if(!first||!second||value(first)<=value(neck)||first.bar>=neck.bar||neck.bar>=second.bar)continue;
   first.label=top?'左顶':'左底';second.label=top?'右顶':'右底';neck.label='颈线';
   neck.level=true;
   const cross=points.find(p=>p.bar>second.bar&&p.close&&value(p)<value(neck));
   if(cross)cross.label=top?'跌破':'上破';
   break;
  }
 }else if(kind==='V形底'||kind==='黄金坑'){
  const low=points.reduce((a,b)=>a.value<=b.value?a:b);
  if(low.low&&low!==points[0]&&low!==last)low.label=kind==='V形底'?'V 底':'坑底';
 }else if(kind==='头肩顶'||kind==='头肩底'){
  const top=kind==='头肩顶';
  const peaks=points.filter(p=>top?p.high:p.low);
  if(peaks.length===3&&peaks[1].value===(top?Math.max:Math.min)(...peaks.map(p=>p.value))){
   peaks.forEach((p,i)=>p.label=['左肩','头部','右肩'][i]);
  }
 }
 return {...result,points};
}
