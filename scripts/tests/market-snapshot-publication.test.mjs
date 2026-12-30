import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {applyBasis, applyVix, marketSnapshotWorker} from '../lib/market-snapshot-publication.mjs';

const yesterday='2026-12-14', today='2026-12-15';
const basisData={schema:1,date:today,series:Object.fromEntries(
  ['IH','IF','IC','IM'].map(id=>[id,{indexClose:3000,annualizedPct:-9.1,spreadPoints:-1.1,changePp:0.2}]))};
const earlier=[yesterday,2900,-9,1,0];
const january=['2026-01-30',2800,-8,2,1];
const oldBasis={date:yesterday,daily:[earlier],monthly:[january,earlier]};
const host='https://etf.jtxaionline.com';
const path='/api/community/market-snapshot';
const key='isolated-test';
const sha='a'.repeat(40);
const post=(data,keyValue=key,commit=sha)=>new Request(host+path,{
  method:'POST',body:JSON.stringify(data,null,2),headers:{authorization:'Bearer '+keyValue,
    'x-snapshot-kind':'basis','x-merge-sha':commit,'x-pr':'113'}
});
const upstream={async fetch(request) {
  if(new URL(request.url).pathname==='/api/basis/charts' && request.headers.get('referer'))return Response.json(oldBasis);
  return new Response(null,{status:403});
}};

test('isolated data publishing is authenticated, idempotent and monotonic',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../market-snapshot-publication.sql',import.meta.url),'utf8'));
  const prepare=sql=>({bind:(...args)=>({
    first:async()=>db.prepare(sql).get(...args),
    all:async()=>({results:db.prepare(sql).all(...args)})
  })});
  const env={MARKET_PUBLICATIONS:{prepare},MARKET_SNAPSHOT_PUBLISH_KEY:key};
  const {fetch}=marketSnapshotWorker(upstream);
  assert.equal((await fetch(post(basisData,'different'),env)).status,403);
  const inserted=await (await fetch(post(basisData),env)).json();
  assert.equal(inserted.status,'published');
  assert.equal((await (await fetch(post(basisData),env)).json()).status,'already-stored');
  assert.equal((await fetch(post({...basisData,date:yesterday}),env)).status,409);
  const changed=structuredClone(basisData);
  changed.series.IH.indexClose++;
  assert.equal((await fetch(post(changed,key,'b'.repeat(40)),env)).status,409);
  assert.equal(db.prepare('SELECT count(*) AS n FROM market_snapshot_publications').get().n,1);

  const url=host+'/api/basis/charts?index=000016.SH';
  assert.equal((await fetch(new Request(url),env)).status,403);
  const view=await (await fetch(new Request(url,{headers:{referer:host+'/basis/'}}),env)).json();
  assert.deepEqual(view,applyBasis(structuredClone(oldBasis),'IH',[{data:basisData}]));
  assert.deepEqual(view.daily,[earlier,[today,3000,-9.1,-1.1,0.2]]);
  assert.deepEqual(view.monthly,[january,view.daily.at(-1)]);
  db.close();
});

test('VIX extension preserves recorded fund data and leaves unsupplied fields empty',()=>{
  const vix={asOf:yesterday,minDate:yesterday,calendar:[yesterday],
    series:[{id:'sse50',records:[{date:yesterday,close:2900,vix:16,status:'ok',warning:null}]}],
    etfs:[{id:'sse50',records:[{date:yesterday,close:2.7,netFlow:33}]}],
    quality:{funds:[{id:'sse50',latest:{price:yesterday,flow:yesterday,vix:yesterday}}]}};
  const date={date:today,series:{sse50:{value:17,status:'ok',warning:null}}};
  const next=applyVix(structuredClone(vix),[{data:date,sha}]);
  assert.deepEqual(next.series[0].records[0],vix.series[0].records[0]);
  assert.deepEqual(next.etfs[0].records[0],vix.etfs[0].records[0]);
  assert.deepEqual(next.series[0].records[1],{date:today,close:null,vix:17,status:'ok',warning:null});
  assert.deepEqual(next.quality.funds[0].latest,{price:yesterday,flow:yesterday,vix:today});
});

test('FtShare basis uses the latest quote per contract, selects by volume and keeps source series separate', async () => {
  const { project, withHistory } = await import('../../cases/basis/collect.mjs');
  const futures = [], indices = [];
  const mapping = {IF:300, IH:16, IC:905, IM:852};
  for (const [prefix, symbol] of Object.entries(mapping)) {
    for (const [i,day] of ['20261030','20261102','20261103'].entries()) {
      indices.push({trade_date:day, symbol_id:symbol, price_full:100});
      const date = day.replace(/^(....)(..)(..)$/, '$1-$2-$3');
      const row = {trade_date:day, code_prefix:prefix, delivery_code:2611, volume:20,
        price:95, index_price:100, basis:-5, basis_ann_pct:i-5};
      futures.push({...row,timestamp:date+' 15:00:00.000'},
        {...row,delivery_code:2612,volume:30,timestamp:date+' 15:00:00.000',basis_ann_pct:-12},
        {...row,volume:35,timestamp:date+' 15:30:00.000'});
    }
  }
  const {date,source,series} = project(futures.reverse(),indices);
  const view = {date,source,...series['000300.SH']};
  assert.deepEqual(view.daily.at(-1),['2026-11-03',100,-3,-5,2]);
  assert.deepEqual(view.monthly,[view.daily[0],view.daily[2]]);
  const oldRow = ['2021-01-29', 2800, null, -2, null];
  const lastOld = ['2026-10-29', 3000, -7, -4, 1];
  const replaced = ['2026-10-30', 3100, -6, -3, 2];
  const archive = {date:'2026-10-30', series:Object.fromEntries(Object.keys(series).map(code =>
    [code,{coverage:'2021-02-01',daily:[lastOld,replaced],monthly:[oldRow,replaced]}]))};
  const merged = withHistory({date,source,series},archive).series['000300.SH'];
  assert.deepEqual(merged.daily,[lastOld,...view.daily]);
  assert.deepEqual(merged.monthly,[oldRow,...view.monthly]);
  assert.equal(merged.coverage,'2021-02-01');
  assert.deepEqual(merged.daily.slice(1,3).map(row=>row[4]),[null,null]);
  const legacy = {data:{...basisData,date:'2026-11-04'}};
  assert.deepEqual(applyBasis(structuredClone(view),'IF',[legacy]),view);
  assert.equal(applyBasis(structuredClone(view),'IF',[{data:{...legacy.data,source}}]).date,'2026-11-04');
});

test('cloud basis retries delayed closes, publishes all four series once and advances the chart', async () => {
  const { collectScheduled, nextBasisCheck } = await import('../../cases/basis/cloud-worker.mjs');
  const { basis, basisSource } = await import('../lib/market-snapshot-schema.mjs');
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../market-snapshot-publication.sql',import.meta.url),'utf8'));
  const binding = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return {first: () => stmt.get(), bind: (...args) => ({
        execute: () => ({meta:stmt.run(...args)}),
        all: () => ({results:stmt.all(...args)})
      })};
    },
    batch: rows => rows.map(row => row.execute())
  };
  const dates = ['2026-12-14','2026-12-15','2026-12-16','2026-12-17'];
  const futures = [], index = [];
  for (const [prefix,code] of Object.entries(basis)) {
    for (const [i,date] of dates.entries()) {
      const trade_date = date.replaceAll('-','');
      index.push({trade_date,symbol_id:parseInt(code,10),price_full:100});
      futures.push({trade_date,code_prefix:prefix,delivery_code:2612,volume:7,price:97,
        index_price:100,basis:-3,basis_ann_pct:-4+i,timestamp:date+' 15:00:00.000'});
    }
  }
  const last = futures.at(-1);
  last.timestamp = dates.at(-1)+' 14:58:00.000';
  const env = {MARKET_PUBLICATIONS:binding,FTSHARE_API_KEY:'fixture',BASIS_START_DATE:dates[2]};
  const api = async url => {
    const params = new URL(url).searchParams;
    for(const [name,value] of Object.entries({utm_source:'ftshare_fincase',utm_medium:'referral',utm_campaign:'ftshare-ecosystem'}))
      assert.equal(params.get(name),value);
    return Response.json({code:200,data:{futures,index,count:futures.length}});
  };
  const now = Date.parse(dates[3]+'T16:10:00+08:00');
  assert.deepEqual(await collectScheduled(now,env,api),{added:1,latest:dates[2]});
  assert.equal(nextBasisCheck(now,dates[2]),now+30*60000);
  last.timestamp = dates[3]+' 15:00:00.000';
  assert.deepEqual(await collectScheduled(now,env,api),{added:1,latest:dates[3]});
  assert.deepEqual(await collectScheduled(now,env,()=>assert.fail('duplicate request')),{added:0,latest:dates[3]});
  const previous = {date:dates[1],source:basisSource,daily:[],monthly:[]};
  const worker = marketSnapshotWorker({fetch:()=>Response.json(previous)});
  const response = await worker.fetch(new Request(host+'/api/basis/charts?index='+basis.IF),env,{});
  assert.deepEqual((await response.json()).daily,[[dates[2],100,-2,-3,2],[dates[3],100,-1,-3,2]]);
  const friday = Date.parse('2026-12-18T16:10:00+08:00');
  assert.equal(nextBasisCheck(friday,'2026-12-18'), Date.parse('2026-12-21T16:10:00+08:00'));
  db.close();
});
