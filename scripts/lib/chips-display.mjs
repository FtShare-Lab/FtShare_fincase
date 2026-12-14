// Only the approved public projections are routed through this reader.
export const chartFeeds = new Map([
 ['/chips/snapshot.json',['510300.SH','510050.SH','510500.SH','159915.SZ','588000.SH']],
 ['/chips/a-example.json',['600519.SH','688981.SH']],
 ['/chips/us-example.json',['NVDA']],
 ['/chips/hk-example.json',['00700.HK']],
 ['/chips/order-flow.json',['510300.SH','510050.SH','510500.SH','159915.SZ','588000.SH','600519.SH','688981.SH']]
]);
export async function chipDaily(request,env,ctx,path){
 if(!chartFeeds.has(path))return new Response(null,{status:404});
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
 const fallback=()=>env.ASSETS.fetch(request);
 if(!env.FTSHARE_CACHE)return fallback();
 const canonical=new URL(request.url);
 canonical.search='';
 const cacheKey=new Request(canonical.toString());
 const respond=res=>request.method==='HEAD'?new Response(null,{headers:res.headers}):res;
 try{
  const cached=await globalThis.caches?.default?.match(cacheKey);
  if(cached?.headers.get('x-ftshare-daily-source')==='published')return respond(cached);
  const snapshot=await env.FTSHARE_CACHE.get('charts:chips:bundle:v1',{type:'json',cacheTtl:60});
  const doc=snapshot?.files?.[path.slice(7)],symbols=chartFeeds.get(path);
  if(snapshot?.schema!==1||!doc?.funds||Object.keys(doc.funds).length!==symbols.length)return fallback();
  const order=path.endsWith('/order-flow.json');
  for(const code of symbols){
   const v=doc.funds[code];
   if(order ? !v?.days||!Object.keys(v.days).length : !Array.isArray(v)||v.length<460||!Number.isFinite(v.at(-1).close))return fallback();
  }
  const res=Response.json(doc,{headers:{'cache-control':'public, max-age=60','x-ftshare-daily-source':'published','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow'}});
  if(globalThis.caches?.default)ctx.waitUntil(caches.default.put(cacheKey,res.clone()).catch(()=>{}));
  return respond(res);
 }catch{return fallback()}
}
