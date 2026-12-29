import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {basis, validate} from './lib/market-snapshot-schema.mjs';
import {matchesSnapshot} from './lib/market-snapshot-publication.mjs';

const production='https://etf.jtxaionline.com';
const repo='FtShare-Lab/FtShare_fincase';
const allowedSources=new Set([repo.toLowerCase(),'jasperyeoh/ftshare_fincase']);
const names=['vix','basis'];
const file=kind=>'data/public-snapshots/'+kind+'.json';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trimEnd();
const gh=(route)=>JSON.parse(execFileSync('gh',['api','repos/'+repo+route],{encoding:'utf8'}));
const shaPattern=/^[a-f0-9]{40}$/;
const exactSha=sha=>assert(shaPattern.test(sha),'Missing or invalid Git SHA');

function candidate(sha,kind){
  exactSha(sha);
  const changed=git('diff','--name-only',sha+'^1',sha).split('\n');
  assert.deepEqual(changed,[file(kind)],'The merge must change only its display snapshot');
  const pr=gh('/commits/'+sha+'/pulls').find(item=>item.merge_commit_sha===sha && item.merged_at);
  assert(pr && pr.base.ref==='test' && pr.base.repo.full_name.toLowerCase()===repo.toLowerCase(),'Only an official merged test PR may publish');
  assert.equal(pr.user.login,'jasperyeoh');
  const source=pr.head.repo?.full_name?.toLowerCase();
  assert(allowedSources.has(source),'Unexpected snapshot PR source repository');
  assert(pr.head.ref.startsWith('data/public-snapshots-'+kind+'-'));
  exactSha(pr.head.sha);
  const diff=gh('/pulls/'+pr.number+'/files?per_page=100');
  assert.deepEqual(diff.map(f=>f.filename),[file(kind)]);
  const text=git('show',sha+':'+file(kind));
  const blob=gh('/git/blobs/'+git('rev-parse',sha+':'+file(kind)));
  assert.equal(Buffer.from(blob.content,'base64').toString('utf8').trimEnd(),text);
  const headFile=gh('/contents/'+file(kind)+'?ref='+pr.head.sha);
  assert.equal(headFile.sha,blob.sha,'Merge blob differs from the reviewed PR');
  const runs=gh('/actions/workflows/ci.yml/runs?event=pull_request&head_sha='+pr.head.sha).workflow_runs;
  assert(runs.some(run=>run.head_sha===pr.head.sha && run.head_repository?.full_name?.toLowerCase()===source &&
    run.conclusion==='success' && new Date(run.updated_at)<=new Date(pr.merged_at) &&
    gh('/actions/runs/'+run.id+'/jobs').jobs.some(job=>job.name==='validate-public-snapshot' && job.conclusion==='success')),
  'Missing successful snapshot CI for the reviewed PR head');
  return {sha,pr:pr.number,text,data:validate(kind,text)};
}

async function request(origin, route, options={}) {
  const response=await fetch(origin+route,{...options,redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{referer:origin+(route.includes('/basis/')?'/basis/':'/vix/'),...options.headers}});
  assert(response.ok,'HTTP '+response.status+' for '+route);
  return response.json();
}

async function charts(origin,kind) {
  if (kind==='vix') return request(origin,'/api/vix/charts');
  return Object.fromEntries(await Promise.all(Object.entries(basis).map(async ([id,code])=>
    [id,await request(origin,'/api/basis/charts?index='+code)])));
}

async function run(origin,kind,item,readOnly) {
  const {data,sha,pr,text}=item;
  const current=await charts(origin,kind);
  if (matchesSnapshot(kind,data,current)) {
    console.log(`#${pr} ${kind} ${data.date} already live, no write`);
    return;
  }
  if (readOnly) throw Error(`#${pr} ${kind} does not match the live chart`);
  const currentDate=kind==='vix'?current.asOf:current.IH.date;
  if (kind==='basis') assert(Object.values(current).every(series=>series.date===currentDate),'Basis coverage differs by contract');
  assert(data.date>currentDate,'Snapshot is stale or conflicts with live data');

  const key=process.env.MARKET_SNAPSHOT_PUBLISH_KEY;
  assert(key,'Missing the data publisher credential');
  const receipt=await request(origin,'/api/community/market-snapshot',{
    method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json',
      'x-merge-sha':sha,'x-pr':String(pr),'x-snapshot-kind':kind},body:text
  });
  assert.equal(receipt.date,data.date);
  assert.equal(receipt.kind,kind);
  for (let attempt=0;attempt<5;attempt++){
    if (matchesSnapshot(kind,data,await charts(origin,kind))) {
      console.log(`#${pr} ${kind} ${data.date} published and verified`);
      return;
    }
    await delay(2000);
  }
  throw Error('Publication readback differs from approved snapshot');
}

const [mode,kind,sha,preview]=process.argv.slice(2);
if (['readback','preview'].includes(mode)){
  assert(names.includes(kind));
  if (mode==='preview') {
    const project=process.env.FTSHARE_PREVIEW_PROJECT;
    assert(project && /^[a-z0-9-]+$/.test(project),'Set a Pages preview project');
    const match=/^https:\/\/[a-f0-9]{8}\.([a-z0-9-]+)\.pages\.dev$/.exec(preview);
    assert(match && match[1]===project,'Expected an immutable isolated Pages preview');
  }
  await run(mode==='preview'?preview:production,kind,candidate(sha,kind),mode==='readback');
} else {
  const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
  assert.equal(process.env.GITHUB_EVENT_NAME,'push');
  assert.equal(event.ref,'refs/heads/test');
  assert.equal(event.repository.full_name.toLowerCase(),repo.toLowerCase());
  exactSha(event.before);
  exactSha(event.after);
  assert.equal(git('rev-parse','HEAD'),event.after,'Checkout differs from the push');
  const commits=git('rev-list','--first-parent','--reverse',event.before+'..'+event.after).split('\n').filter(Boolean);
  assert(commits.length>0&&commits.length<=20,'Unexpected publication batch size');
  assert.equal(git('rev-parse',commits[0]+'^1'),event.before,'No fast-forward publication baseline');
  const queue=[];
  for (const commit of commits) for (const kind of names) {
    if (git('diff','--name-only',commit+'^1',commit,'--',file(kind))) queue.push([kind,candidate(commit,kind)]);
  }
  if (queue.length) {
    for(const [kind,item] of queue) await run(production,kind,item,false);
  } else {
    for (const kind of names) {
      const sha=git('log','-1','--first-parent','--format=%H','--',file(kind));
      await run(production,kind,candidate(sha,kind),false);
    }
  }
}
