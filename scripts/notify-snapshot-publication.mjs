import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';

const repo='FtShare-Lab/FtShare_fincase';
const types={
  vix:{file:'data/public-snapshots/vix.json',author:'jasperyeoh'},
  basis:{file:'data/public-snapshots/basis.json',author:'jasperyeoh'},
  kol:{file:'cases/kol-opinion-map/frontend/board-data.js',author:'gigaflw'}
};
const shaPattern=/^[a-f0-9]{40}$/;
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trimEnd();
const gh=path=>JSON.parse(execFileSync('gh',['api','repos/'+repo+path],{encoding:'utf8'}));

function notifications(event,kinds){
  assert.equal(event.ref,'refs/heads/test');
  assert.equal(event.repository.full_name.toLowerCase(),repo.toLowerCase());
  assert(shaPattern.test(event.before)&&shaPattern.test(event.after));
  const commits=git('rev-list','--first-parent','--reverse',event.before+'..'+event.after).split('\n').filter(Boolean);
  assert(commits.length<=20,'Unexpected notification batch size');
  assert(!commits.length||git('rev-parse',commits[0]+'^1')===event.before);
  const out=[];
  for(const commit of commits){
    const changed=git('diff','--name-only',commit+'^1',commit).split('\n');
    if(changed.length!==1)continue;
    const kind=kinds.find(kind=>changed[0]===types[kind].file);
    if(!kind)continue;
    const {file,author}=types[kind];
    const pull=gh('/commits/'+commit+'/pulls').find(pr=>pr.merge_commit_sha===commit&&pr.merged_at);
    if(!pull)continue;
    if(pull.base?.ref!=='test'||pull.base.repo.full_name.toLowerCase()!==repo.toLowerCase()||pull.user.login!==author||
       ![repo.toLowerCase(),author+'/ftshare_fincase'].includes(pull.head.repo?.full_name?.toLowerCase()))continue;
    const text=git('show',commit+':'+file);
    const data=kind==='kol'?JSON.parse(/^window\.BOARD\s*=\s*(\{[\s\S]*\})\s*;?$/.exec(text)[1]).meta:JSON.parse(text);
    assert(/^\d{4}-\d{2}-\d{2}$/.test(data.date));
    out.push({kind,pr:pull.number,sha:commit,date:data.date});
  }
  return out;
}

async function deliver(payload){
  const relay=process.env.PR_NOTICE_URL;
  assert(relay && URL.canParse(relay),'Missing or invalid notice destination');
  const url=new URL(relay);
  assert(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash,'Invalid notice destination');
  const key=process.env.PR_NOTICE_KEY;
  assert(key,'Missing notification relay credential');
  for(let attempt=0;attempt<3;attempt++){
    try{
      const res=await fetch(relay,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(payload)});
      if(res.ok){
        const {status}=await res.json();
        assert(['sent','already_sent'].includes(status));
        console.log(`PR #${payload.pr} notification ${status}`);
        return;
      }
      if(![409,429,500,502,503,504].includes(res.status)||attempt===2){
        throw Error('Notification relay HTTP '+res.status);
      }
    }catch(error){
      if(attempt===2||/^Notification relay HTTP (400|403|404|405)$/.test(error.message))throw error;
    }
    await delay(3000*(attempt+1));
  }
}

const [group,dry]=process.argv.slice(2);
assert(['markets','kol'].includes(group));
assert(process.env.GITHUB_EVENT_NAME==='push');
const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
const items=notifications(event,group==='kol'?['kol']:['vix','basis']);
if(dry==='--dry-run'){
  console.log(JSON.stringify(items));
}else{
  assert.equal(git('rev-parse','HEAD'),event.after,'Checkout differs from publication event');
  const result=process.env.PUBLICATION_RESULT;
  assert(['success','failure'].includes(result));
  const reason=process.env.PUBLICATION_REASON||'publish';
  for(const item of items)await deliver(result==='success'?{...item,result}:{...item,result,reason});
}
