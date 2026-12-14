// Keep only the newest update per chart and paint visible charts one frame at a time.
export function createChartQueue({elements,render,onError=()=>{},onVisible=()=>{},requestFrame=globalThis.requestAnimationFrame,Observer=globalThis.IntersectionObserver,paused=false,priorityId=null}){
 const pending=new Map(),visible=new Set();let frame=null;
 // Prepare the first chart even if late content shifts it below the viewport.
 let priority=priorityId;
 function canPaint([id,{element}]){
  return (id===priority||visible.has(id))&&element.clientWidth>0&&element.clientHeight>0;
 }
 function schedule(){
  if(paused||frame!==null||![...pending].some(canPaint))return;
  frame=requestFrame(()=>{
   frame=null;
   const candidates=[...pending].filter(canPaint);
   const next=candidates.find(([id])=>id===priority)??candidates[0];
   if(!next)return;
   const [id,value]=next;pending.delete(id);if(id===priority)priority=null;
   try{render(id,value.option,value.resetZoom);}catch(error){onError(id,error);}
   schedule();
  });
 }
 const observer=Observer?new Observer(entries=>{
  for(const e of entries){if(e.isIntersecting){visible.add(e.target.id);onVisible(e.target.id);}else visible.delete(e.target.id);}
  schedule();
 },{rootMargin:'200px 0px'}):null;
 const nodes=new Map(elements.map(e=>[e.id,e]));
 for(const e of elements){if(observer)observer.observe(e);else visible.add(e.id);}
 return {
  set(id,option,resetZoom=false){const element=nodes.get(id);if(!element)return;pending.set(id,{element,option,resetZoom:resetZoom||pending.get(id)?.resetZoom||false});schedule();},
  start(){paused=false;schedule();},
  refresh:schedule,
  has:id=>pending.has(id)
 };
}
export function showChartError(element,label='行情暂不可用'){
 if(!element)return;
 element.setAttribute('aria-busy','false');element.replaceChildren();
 const box=element.ownerDocument.createElement('div');box.className='chart-loading-state';
 const text=element.ownerDocument.createElement('span');text.textContent=label;
 const retry=element.ownerDocument.createElement('button');retry.type='button';retry.textContent='重新加载';retry.onclick=()=>globalThis.location.reload();
 box.append(text,retry);element.append(box);
}

export function hasNewLiveSnapshot(next, previous) {
 if (!previous) return true;
 if (next.date !== previous.date) return next.date > previous.date;
 return next.fetched_at > previous.fetched_at;
}
