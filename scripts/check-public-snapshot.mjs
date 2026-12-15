import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const vix=['sse50','csi300','csi500','csi1000','chinext','star50'];
const basis={IH:'000016.SH',IF:'000300.SH',IC:'000905.SH',IM:'000852.SH'};
const files={'data/public-snapshots/vix.json':'vix','data/public-snapshots/basis.json':'basis'};
const exact=(obj,keys)=>{
  assert(obj&&typeof obj==='object'&&!Array.isArray(obj),'Expected an object');
  assert.deepEqual(Object.keys(obj).sort(),[...keys].sort(),'Unexpected or missing fields');
};
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const inRange=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;

export function validate(kind,text,now=new Date()){
  assert(['vix','basis'].includes(kind));
  assert(Buffer.byteLength(text)<=8192,'Snapshot exceeds the allowed size');
  const data=JSON.parse(text);
  assert.equal(text.trimEnd(),JSON.stringify(data,null,2),'Use canonical two-space JSON without duplicate fields');
  const ids=kind==='vix'?vix:Object.keys(basis);
  exact(data,kind==='vix'?['schema','date','asOf','series']:['schema','date','series']);
  const today=new Date(now.valueOf()+28800000).toISOString().slice(0,10);
  assert.equal(data.schema,1);
  assert(validDate(data.date)&&data.date<=today,'Invalid or future trading date');
  assert(![0,6].includes(new Date(data.date).getUTCDay()),'Weekend trading date');
  if(kind==='vix'){
    assert(typeof data.asOf==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?\+08:00$/.test(data.asOf)
      &&data.asOf.slice(0,10)===data.date&&Number.isFinite(Date.parse(data.asOf))&&Date.parse(data.asOf)<=now.valueOf(),'Invalid or future VIX source time');
  }
  exact(data.series,ids);
  for(const id of ids){
    const r=data.series[id];
    if(kind==='vix'){
      exact(r,['value','status','warning']);
      assert(inRange(r.value,0.000001,1000),'Invalid VIX value');
      assert.equal(r.status,'ok');
      assert([null,'extrapolated_30d'].includes(r.warning),'Unsupported VIX warning');
    }else{
      exact(r,['indexClose','annualizedPct','spreadPoints','changePp']);
      assert(inRange(r.indexClose,0.01,1000000),'Invalid index close');
      for(const k of ['annualizedPct','spreadPoints','changePp'])assert(inRange(r[k],-100000,100000),'Invalid basis value');
    }
  }
  return data;
}
export function compareBase(data,previous){
  assert(!previous||data.date>=previous.date,'Snapshot date regression');
  if(previous&&data.date===previous.date){
    assert(data.asOf&&Date.parse(data.asOf)>Date.parse(previous.asOf),'Same-date overwrite requires a newer VIX source time or manual basis review');
    assert.notDeepEqual(data.series,previous.series,'No data change');
  }
}
async function body(route,fetcher){
  const res=await fetcher('https://etf.jtxaionline.com'+route,{
    headers:{referer:'https://etf.jtxaionline.com'+(route.includes('basis')?'/basis/':'/vix/')},
    redirect:'error',signal:AbortSignal.timeout(12000)
  });
  assert(res.ok,'Cannot verify formal snapshot');
  return res.json();
}
export async function compareLive(kind,data,fetcher=fetch){
  if(kind==='vix'){
    const current=await body('/api/vix/charts',fetcher);
    assert(validDate(current.asOf)&&data.date>=current.asOf,'VIX date regression against formal site');
    if(data.date===current.asOf){
      for(const id of vix){
        const same=current.series.find(x=>x.id===id)?.records.find(x=>x.date===data.date);
        assert(same&&same.vix===data.series[id].value&&same.status===data.series[id].status
          &&(same.warning||null)===data.series[id].warning,'Same-day VIX differs from formal site and needs manual review');
      }
    }
  }else{
    await Promise.all(Object.entries(basis).map(async([id,code])=>{
      const current=await body('/api/basis/charts?index='+code,fetcher);
      assert(validDate(current.date)&&data.date>=current.date,'Basis date regression against formal site');
      if(data.date===current.date){
        const row=current.daily.at(-1),r=data.series[id];
        assert.deepEqual(row,[data.date,r.indexClose,r.annualizedPct,r.spreadPoints,r.changePp],
          'Same-day basis differs from formal site and needs manual review');
      }
    }));
  }
}
export function singleFile(changes){
  const [status,file,extra]=changes;
  assert(['A','M'].includes(status)&&Object.hasOwn(files,file)&&extra===undefined,
    'PR must add or modify exactly one permitted snapshot file');
  return {kind:files[file],file};
}
async function main(){
  const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')),pr=event.pull_request;
  assert(pr?.base?.ref==='test'&&/^\d+$/.test(String(pr.number)));
  assert(/^[a-f0-9]{40}$/.test(pr.base.sha)&&/^[a-f0-9]{40}$/.test(pr.head.sha));
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:1024*1024}).trimEnd();
  git('fetch','--no-tags','origin','refs/pull/'+pr.number+'/head');
  const head=git('rev-parse','FETCH_HEAD');
  assert.equal(head,pr.head.sha,'PR changed, run checks again for the latest commit');
  const changes=git('diff','--name-status','-z',pr.base.sha+'...'+head,'--').split('\0');
  if(changes.at(-1)==='')changes.pop();
  const {kind,file}=singleFile(changes);
  const slot=git('ls-tree',head,'--',file);
  assert(slot.startsWith('100644 blob '),'Snapshot must be a regular non-executable file');
  const data=validate(kind,git('show',head+':'+file));
  if(git('ls-tree',pr.base.sha,'--',file))compareBase(data,validate(kind,git('show',pr.base.sha+':'+file)));
  await compareLive(kind,data);
  const summary=`Validated ${kind.toUpperCase()} snapshot for ${data.date}. ${Object.keys(data.series).length} series. Read-only review.\n`;
  console.log(summary);
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
