import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import { basis, validDate, validate } from './lib/market-snapshot-schema.mjs';
export { validate };
const vix=['sse50','csi300','csi500','csi1000','chinext','star50'];
const files={'data/public-snapshots/vix.json':'vix','data/public-snapshots/basis.json':'basis'};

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
      assert.equal(data.source, current.source, 'Basis snapshot source differs from the formal site');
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
