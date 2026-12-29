const cash=v=>v.toFixed(2);
const volume=v=>v>=1e8?(v/1e8).toFixed(2)+'亿':v>=1e4?(v/1e4).toFixed(1)+'万':String(v);
const day=r=>r.t.slice(0,10);
const short=d=>d.slice(5,10).replace('-','/');
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));

// Lay out short local captions around real anchors. A crowded chart keeps
// the points even when there is no safe space for every caption.
function overlay(markers,bars,x,y,W,top,seam){
 const pins=markers.points.map((p,number)=>{
  const i=bars.findIndex(r=>r.t===p.t);
  return {...p,i,number,cx:x(i),cy:y(p.value)};
 }).filter(p=>p.i>=0);
 if(!pins.length)return '';
 const areas=[];
 let leaders='',captions='';
 const dots=[];
 const line=markers.image||markers.ambiguous||markers.missed?'':pins.map(p=>p.cx+','+p.cy).join(' ');
 const neck=pins.find(p=>p.level);
 const level=neck?'<path class="neck" d="M'+neck.cx+' '+neck.cy+'H'+pins.at(-1).cx+'"/>':'';
 const important=p=>['开盘','收盘','高点','低点'].includes(p.label)?0:1;
 const structural=pins.filter(important).length>=2;
 const ordered=[...pins].sort((a,b)=>important(b)-important(a));
 for(const p of ordered){
  const {cx,cy,value,label}=p;
  const content=markers.image?String(p.number+1):label;
  const w=content.length*10+10;
  const above=p.high&&!p.low||(!p.low&&cy<(seam+top)/2);
  let box;
  for(const shift of [0,1,2]){
   for(const sign of (above?[-1,1]:[1,-1])){
    for(const dx of [0,-w*.68,w*.68]){
     const a=clamp(cx+dx,w/2+1,W-w/2-1),b=cy+sign*(19+shift*23);
     if(b<top+9||b>seam-10)continue;
     if(areas.some(r=>Math.abs(a-r.a)<w+4&&Math.abs(b-r.b)<22))continue;
     if(pins.some(q=>Math.abs(a-q.cx)<w/2+4&&Math.abs(b-q.cy)<14))continue;
     let covers=0;
     for(let j=0;j<bars.length;j++){
      if(Math.abs(x(j)-a)<w/2+1&&y(bars[j].h)<b+10&&y(bars[j].l)>b-10)covers++;
     }
     const score=covers*12+shift*10+Math.abs(a-cx)*.16+(sign===(above?-1:1)?0:18);
     if(!box||box.score>score)box={a,b,score};
    }
   }
  }
  const tooltip=p.t.slice(5)+' · '+label+' '+cash(value);
  dots[p.number]='<g class="anchor" data-index="'+p.i+'" data-time="'+p.t+'" data-price="'+value+'"><title>'+tooltip+'</title><circle cx="'+cx+'" cy="'+cy+'" r="4"/></g>';
  if((structural&&!important(p))||!box||box.score>65||!important(p)&&(box.score>52||pins.some(q=>q!==p&&important(q)&&Math.hypot(q.cx-cx,q.cy-cy)<24)))continue;
  const {a,b}=box;areas.push(box);
  leaders+='<path class="leader" d="M'+cx+' '+cy+' L'+a+' '+b+'"/>';
  captions+='<g class="caption" data-index="'+p.i+'"><title>'+tooltip+'</title><rect x="'+(a-w/2)+'" y="'+(b-9)+'" width="'+w+'" height="18" rx="4"/><text x="'+a+'" y="'+(b+4)+'" text-anchor="middle">'+content+'</text></g>';
 }
 return '<g class="anchors">'+level+'<polyline class="link" points="'+line+'"/>'+leaders+dots.join('')+captions+'</g>';
}

export function candleChart(host,all,record,markers={points:[]},wide=false,aligned=false) {
 host.classList.remove('inspecting');
 const days=[...new Set(all.map(day))];
 if(days.at(-1)!==record.date||all.at(-1)?.end!=='15:00'){
  host.textContent='当日分钟行情不完整，请切换至标注图。';
  return ()=>{};
 }
 const leftEdge=all.findIndex(r=>r.t>=record.start_time);
 const rightEdge=all.findLastIndex(r=>r.t<=record.end_time);
 const focused=!wide&&leftEdge>=0&&rightEdge>=leftEdge;
 const stop=aligned?all.length:focused?Math.min(all.length,rightEdge+9):all.length;
 const offset=aligned?Math.max(0,all.length-(markers.grid?.count||80)):focused?Math.max(0,Math.min(leftEdge-10,stop-38)):
   Math.max(0,Math.min(leftEdge<0?all.length:leftEdge,all.length-128));
 const bars=all.slice(offset,stop);
 const start=aligned ? 0.5 : 0;
 host.classList.toggle('alignSource',aligned);
 host.dataset.bars=bars.length;
 const anchors=markers.points.map(p=>({...p,index:bars.findIndex(b=>b.t===p.t)})).filter(p=>p.index>=0);
 const mean=n=>bars.map((_,i)=>{
  const end=offset+i+1;
  return end<n?null:all.slice(end-n,end).reduce((s,x)=>s+x.c,0)/n;
 });
 const ma5=mean(5),ma20=mean(20);
 host.innerHTML='<div class="legend"></div><div class="plot" tabindex="0" role="img" aria-label="15 分钟 K 线与成交量，左右键查看各根行情"></div>';
 const plot=host.querySelector('.plot'),legend=host.querySelector('.legend');
 const rail=document.createElement('div');
 rail.className='pointRail';rail.setAttribute('aria-label','按时间排列的关键点');
 const tooltip=document.createElement('div');tooltip.className='quoteTip';tooltip.hidden=true;
 const cursorDefault=bars.length-1;
 let active=cursorDefault,step,scale,pinned=-1;
 for(const p of anchors){
  const btn=document.createElement('button');
  btn.className='stepPoint';btn.dataset.index=p.index;
  btn.setAttribute('aria-pressed','false');
  btn.setAttribute('aria-label',p.t+' '+p.label+' '+cash(p.value));
  const num=document.createElement('b');num.textContent=cash(p.value);
  btn.append(p.label,num);
  btn.onclick=()=>select(p.index);
  btn.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();pinned=-1;quote(cursorDefault,false)}
  };
  btn.onpointerenter=e=>{if(e.pointerType==='mouse'&&pinned<0)quote(p.index,true)};
  btn.onpointerleave=()=>{if(pinned<0)quote(cursorDefault,false)};
  rail.append(btn);
 }
 if(anchors.length)host.append(rail);
 host.append(tooltip);
 function select(i){
  pinned=pinned===i?-1:i;
  quote(pinned<0?cursorDefault:pinned,pinned>=0);
 }
 function quote(i,cross){
  active=i;
  const r=bars[i],tone=r.c>=r.o?'bullish':'bearish';
  const date=short(r.t)+' '+r.t.slice(11);
  legend.innerHTML='<span>'+date+'</span><span class="'+tone+'">开 '+cash(r.o)+'　高 '+cash(r.h)+'　低 '+cash(r.l)+'　收 '+cash(r.c)+'</span><span>量 '+volume(r.v)+'</span>';
  const group=plot.querySelector('.cross');
  if(!group)return;
  const pin=anchors.find(p=>p.index===i);
  const price=pin?.value??r.c;
  if(pinned>=0&&pin&&rail.scrollWidth>rail.clientWidth){
   const btn=rail.children[anchors.indexOf(pin)];
   rail.scrollLeft+=btn.getBoundingClientRect().left-rail.getBoundingClientRect().left+(btn.clientWidth-rail.clientWidth)/2;
  }
  for(const dot of plot.querySelectorAll('.anchor,.caption'))dot.classList.toggle('active',cross&&Number(dot.dataset.index)===i);
  for(const btn of rail.children){
   const picked=Number(btn.dataset.index)===i;
   btn.classList.toggle('active',cross&&picked);
   btn.setAttribute('aria-pressed',picked&&pinned>=0);
  }
  group.style.display=cross?'':'none';
  tooltip.hidden=!cross;
  if(cross){
   const x=(i+.5+start)*step,y=scale(price);
   group.querySelector('.vGuide').setAttribute('transform','translate('+x+' 0)');
   group.querySelector('.hGuide').setAttribute('transform','translate(0 '+y+')');
   group.querySelector('.target').setAttribute('transform','translate('+x+' '+y+')');
   const prev=all[offset+i-1]?.c;
   const delta=prev?(r.c/prev-1)*100:null;
   const change=delta===null?'':(delta>0?'+':'')+delta.toFixed(2)+'%';
   tooltip.innerHTML='<strong>'+(pin?pin.label+' '+cash(price):'收盘 '+cash(r.c))+(pinned>=0?' · 已固定':'')+'</strong>'+
    '<span>'+date+'–'+r.end+'</span><span>较上根 <b class="'+(delta>0?'bullish':delta<0?'bearish':'')+'">'+(change||'—')+'</b></span>';
   if(pin&&markers.image&&aligned){
    const src=markers.image,canvas=document.createElement('canvas');
    const width=Math.min(306,src.naturalWidth),height=76;
    canvas.width=width;canvas.height=height;
    canvas.setAttribute('aria-label','原图局部');
    const a=clamp(pin.sourceX-32,0,src.naturalWidth-width),b=clamp(Math.round(pin.sourceY)-55,0,src.naturalHeight-height);
    canvas.getContext('2d').drawImage(src,a,b,width,height,0,0,width,height);
    tooltip.append(canvas);
   }
   tooltip.classList.toggle('excerpt',Boolean(pin&&markers.image&&aligned));
   tooltip.style.left=x>(plot.clientWidth-44)/2?'3px':'auto';
   tooltip.style.right=x>(plot.clientWidth-44)/2?'auto':'46px';
  }
  if(!aligned)plot.querySelector('.ma5').textContent='MA5 '+(ma5[i]?cash(ma5[i]):'—');
  if(!aligned)plot.querySelector('.ma20').textContent='MA20 '+(ma20[i]?cash(ma20[i]):'—');
 }
 function draw(){
  const w=plot.clientWidth,H=plot.clientHeight;
  if(w<120||H<120)return;
  const W=w-44,bottom=H-25,top=25;
  const seam=aligned?Math.min(bottom-62,top+Math.round(W*.45)):Math.round(bottom*.79);
  if(aligned)host.style.setProperty('--plot-seam',(plot.offsetTop+seam)+'px');
  step=W/(bars.length+2*start);
  const x=i=>(i+.5+start)*step;
  const hi=Math.max(...bars.map(r=>r.h)),lo=Math.min(...bars.map(r=>r.l));
  const max=aligned?hi:Math.max(hi,...ma20,...ma5),min=aligned?lo:Math.min(lo,...ma20.filter(Boolean),...ma5.filter(Boolean));
  const gap=Math.max((max-min)*(aligned ? 0.06 : W<450 ? 0.26 : 0.22),.02);
  const g=aligned&&markers.grid;
  const topPrice=g?-g.zero/g.unit:max+gap,basePrice=g?(1440-g.zero)/g.unit:min-gap;
  const y=v=>top+(topPrice-v)/(topPrice-basePrice)*(seam-top);
  scale=y;
  const vmax=Math.max(1,...bars.map(r=>r.v));
  let svg='';
  const line=(x1,y1,x2,y2,color='var(--line)',dash='')=>'<path d="M'+x1+' '+y1+'L'+x2+' '+y2+'" fill="none" stroke="'+color+'" stroke-dasharray="'+dash+'"/>';
  const label=(x,y,str,align='start',cls='')=>'<text class="'+cls+'" x="'+x+'" y="'+y+'" text-anchor="'+align+'">'+str+'</text>';
  const left=bars.findIndex(r=>r.t>=record.start_time),right=bars.findLastIndex(r=>r.t<=record.end_time);
  if(left>=0&&right>=left){
   const a=x(left)-step*(aligned ? 0.6 : 0.5),b=x(right)+step*(aligned ? 0.6 : 0.5);
   const shade=aligned?(record.direction==='bullish'?'var(--up)':'var(--down)'):'var(--accent)';
   svg+='<rect x="'+a+'" y="'+top+'" width="'+(b-a)+'" height="'+(seam-top)+'" fill="'+shade+'" opacity=".105"/>';
   svg+=line(a,top,a,seam,shade,'3 4');
   if(b<W-1)svg+=line(b,top,b,seam,shade,'3 4');
  }
  for(let i=0;i<=4;i++){
   const v=topPrice-(topPrice-basePrice)*i/4;
   svg+=line(0,y(v),W,y(v),'var(--line)','3 3')+label(w-1,y(v)+(i===4?-1:4),cash(v),'end');
  }
  svg+=label(0,14,'','start','ma5')+label(84,14,'','start','ma20');
  svg+=label(W,14,'形态区间','end','windowMark')+'<rect x="'+(W-56)+'" y="5" width="10" height="9" fill="var(--accent)" opacity=".19"/>';
  const dayCount=new Set(bars.map(day)).size,skip=Math.ceil(dayCount*43/W);
  let j=0,lastX=-99;
  for(let i=0;i<bars.length;i++){
   const r=bars[i],cx=x(i),bw=Math.max(1,step*(aligned ? 0.76 : 0.69));
   if(!i||day(r)!==day(bars[i-1])){
    const edge=(i+start)*step;
    if(i)svg+=line(edge,top,edge,bottom,'var(--line)');
    if(j++%skip===0&&Math.min(edge+4,W-28)-lastX>=39){lastX=Math.min(edge+4,W-28);svg+=label(lastX,H-6,short(r.t));}
   }
   const color=r.c>r.o?'var(--up)':r.c<r.o?'var(--down)':'var(--muted)';
   const height=r.v/vmax*(bottom-seam-18);
   svg+=line(cx,y(r.h),cx,y(r.l),color);
   svg+='<rect x="'+(cx-bw/2)+'" y="'+y(Math.max(r.o,r.c))+'" width="'+bw+'" height="'+Math.max(1,Math.abs(y(r.o)-y(r.c)))+'" fill="'+color+'"/>';
   svg+='<rect x="'+(cx-bw/2)+'" y="'+(bottom-height)+'" width="'+bw+'" height="'+height+'" fill="'+color+'" opacity=".66"/>';
  }
  if(!aligned)for(const [values,color] of [[ma5,'var(--ma5)'],[ma20,'var(--ma20)']]){
   const points=values.map((v,i)=>v?x(i)+','+y(v):'').join(' ');
   svg+='<polyline points="'+points+'" stroke="'+color+'" stroke-width="1.35" stroke-linejoin="round" fill="none"/>';
  }
  svg+=line(0,seam,W,seam)+line(0,bottom,W,bottom)+label(0,seam+12,'成交量 / 股')+label(w-1,seam+12,volume(vmax),'end');
  if(!markers.points.length)for(const [v,i,off] of [[hi,bars.findIndex(r=>r.h===hi),-5],[lo,bars.findIndex(r=>r.l===lo),13]]){
   svg+=label(clamp(x(i),20,W-20),y(v)+off,cash(v),'middle','extreme');
  }
  svg+=overlay(markers,bars,x,y,W,top,seam);
  svg+='<g class="cross"><path class="vGuide" d="M0 '+top+' V'+bottom+'"/><path class="hGuide" d="M0 0 H'+W+'"/><circle class="target" r="4"/></g>';
  plot.innerHTML='<svg width="'+w+'" height="'+H+'" aria-hidden="true">'+svg+'</svg>';
  quote(pinned<0?cursorDefault:pinned,pinned>=0);
 }
 function locate(e){
  const pin=e.target.closest('[data-index]');
  if(pin)return Number(pin.dataset.index);
  const x=e.clientX-plot.getBoundingClientRect().left;
  return clamp(Math.floor(x/step-start),0,bars.length-1);
 }
 plot.onpointermove=e=>{if(pinned<0&&e.pointerType!=='touch')quote(locate(e),true)};
 plot.onclick=e=>{plot.focus({preventScroll:true});select(locate(e))};
 plot.onpointerleave=()=>{if(pinned<0)quote(cursorDefault,false)};
 plot.onkeydown=e=>{
  if(e.key==='Escape'){e.preventDefault();pinned=-1;quote(cursorDefault,false)}
  if(['ArrowLeft','ArrowRight'].includes(e.key)){
   e.preventDefault();pinned=clamp(active+(e.key==='ArrowLeft'?-1:1),0,bars.length-1);
   quote(pinned,true);
  }
 };
 plot.onblur=plot.onpointerleave;
 const observer=new ResizeObserver(draw);
 observer.observe(plot);
 draw();
 return ()=>{observer.disconnect();host.classList.remove('alignSource');host.style.removeProperty('--plot-seam');delete host.dataset.bars};
}
