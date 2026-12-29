import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {setTimeout as sleep} from 'node:timers/promises';

const run=promisify(execFile);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const etfs=['510300.SH','510050.SH','510500.SH','159915.SZ','588000.SH'];
const stocks=['600519.SH','688981.SH'];
const feeds=[
  ['snapshot.json',etfs,'ft_v2_etf_candlesticks_batch','none'],
  ['a-example.json',stocks,'ft_v2_stock_candlesticks_batch','none'],
  ['hk-example.json',['00700.HK'],'ft_v2_hk_hk_candlesticks','none'],
  ['us-example.json',['NVDA'],'ft_v1_eastmoney_us_stock_daily_ohlc','forward'],
  ['order-flow.json',[...etfs,...stocks]]
];
const assets=['_headers','_redirects','chips/index.html','chips/chart.js','chips/chart.css','chips/engine.js',
  ...['ftai-mark.svg','ftshare-wordmark-dark.svg','ftshare-wordmark.svg','navigation.css','navigation.js','theme.js'].map(f=>'library/'+f)];
const day=/^\d{4}-\d{2}-\d{2}$/;

function displayProjection(input,symbols,source,adjust){
  const funds={};
  assert.deepEqual(Object.keys(input.funds).sort(),[...symbols].sort());
  if(source){
    assert.equal(input.source,source);assert.equal(input.adjust,adjust);
    for(const symbol of symbols){
      let last='';
      funds[symbol]=input.funds[symbol].map(({date,open,high,low,close,volume})=>{
        assert(day.test(date)&&date>last && [open,high,low,close,volume].every(Number.isFinite)
          && low>0 && low<=Math.min(open,close) && high>=Math.max(open,close) && volume>=0,symbol+' 日线校验失败 '+date);
        last=date;return {date,open,high,low,close,volume};
      });
      assert(last,symbol+' 缺日线');
    }
    return {source,adjust,funds};
  }
  assert.equal(input.unit,'CNY');
  for(const symbol of symbols){
    const series=input.funds[symbol], days={};
    assert.equal(series.source,etfs.includes(symbol)?'ft_v1_eastmoney_etf_flow':'ft_v1_eastmoney_stock_flow');
    for(const [date,{large,small}] of Object.entries(series.days)){
      assert(day.test(date) && [large,small].every(v=>v===null||Number.isFinite(v)));
      days[date]={large,small};
    }
    assert(Object.keys(days).length);
    funds[symbol]={source:series.source,days};
  }
  return {unit:'CNY',funds};
}

export async function readArchivedProjections(root){
  const projected=new Map();
  for(const [file,symbols,source,adjust] of feeds){
    const bytes=await fs.readFile(path.join(root,'preview','chips',file));
    const digest=hash(bytes);
    const archive=file.slice(0,-5)+'-'+digest+'.json';
    assert.equal(hash(await fs.readFile(path.join(root,'archive',archive))),digest,file+' 归档异常');
    projected.set(file,displayProjection(JSON.parse(bytes),symbols,source,adjust));
  }
  return projected;
}

async function cloudFile(origin,name){
  const response=await fetch(origin+'/'+name+'?verify='+Date.now(),{signal:AbortSignal.timeout(15000),cache:'no-store'});
  assert(response.ok,name+' HTTP '+response.status);
  return Buffer.from(await response.arrayBuffer());
}

export async function publishReview(root,config){
  const project=process.env.FTSHARE_PREVIEW_PROJECT, branch='chips-review';
  assert(project && /^[a-z0-9-]+$/.test(project),'Set a Pages preview project');
  const origin='https://'+branch+'.'+project+'.pages.dev';
  const stage=await fs.mkdtemp(path.join(root,'review-'));
  try{
    await fs.mkdir(path.join(stage,'chips'));await fs.mkdir(path.join(stage,'library'));
    const files=new Map();
    for(const name of assets)files.set(name,await fs.readFile(path.join(root,'review-assets',name)));
    const projections=await readArchivedProjections(root);
    for(const [file,symbols,source] of feeds){
      const snap=projections.get(file);
      const name='chips/'+file;
      const previous=JSON.parse(await cloudFile(origin,name));
      for(const symbol of symbols){
        const old=previous.funds[symbol];
        const next=snap.funds[symbol];
        const olderDates=source?old.map(b=>b.date):Object.keys(old.days);
        const newDates=new Set(source?next.map(b=>b.date):Object.keys(next.days));
        assert(olderDates.every(d=>newDates.has(d)),symbol+' 测试站已有日期缺失');
      }
      files.set(name,Buffer.from(JSON.stringify(snap)));
    }
    const visible=[...files.keys()].filter(f=>!f.startsWith('_'));
    async function matches(){
      const checks=await Promise.all(visible.map(async f=>hash(await cloudFile(origin,f))===hash(files.get(f))));
      return checks.every(Boolean);
    }
    if(await matches()){console.log('筹码测试站读回一致，跳过发布');return;}
    for(const [name,bytes] of files)await fs.writeFile(path.join(stage,name),bytes);
    await run(process.execPath,[config.wrangler,'pages','deploy',stage,'--project-name',project,'--branch',branch,'--commit-dirty=true'],{
      cwd:root,timeout:150000,env:{...process.env,PATH:path.dirname(process.execPath)+':'+(process.env.PATH||'')}
    });
    for(let attempt=0;attempt<8;attempt++){
      await sleep(attempt===0?2000:5000);
      if(await matches()){console.log('筹码测试站发布及读回通过');return;}
    }
    throw Error('筹码测试站发布后读回不一致');
  }finally{await fs.rm(stage,{recursive:true,force:true});}
}
