import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {Pool} from '../lib/shared-daily/shared-core.mjs';
import {BAR,CAL,NAV,withShared} from '../lib/shared-daily/shared-adapter.mjs';
import {readFtShare} from '../../cases/sector-flow/collector/gateway.mjs';
import {V1} from '../../cases/sector-flow/collector/model.mjs';

test('previous close accepts either symbol field and drops unusable records',async()=>{
  const records=[{symbol:'000001.SZ',pre_close:'9'}, {ts_code:'600001.SH',pre_close:10},
    {symbol:'invalid',pre_close:8}, {symbol:'000002.SZ',pre_close:0}];
  const result=await readFtShare('dummy',V1+'stk-limit',{},async()=>Response.json({data:{records}}));
  assert.deepEqual(result.rows,[['000001.SZ',9],['600001.SH',10]]);
});

test('two dashboard readers share complete daily bars, calendar and NAV',async()=>{
  const calls=[], symbol='510300.SH', date=20250106;
  const start=Date.parse('2025-01-06T00:00:00+08:00');
  const store=new Map();
  const pool=new Pool({get:k=>store.get(k),put:(k,v)=>store.set(k,v)},{
    async call(name){
      calls.push(name);
      if(name===CAL)return {data:{trade_dates:[date]}};
      assert.equal(name,BAR);
      return {data:[{symbol,ts_millis:start,open:2,close:2,low:1,high:3,turnover:20,volume:10}]};
    },
    async pages(name){
      calls.push(name);
      assert.equal(name,NAV);
      return [{nav_date:date,unit_nav:2}];
    }
  });
  const env={SHARED:{getByName:()=>({read:(...args)=>pool.read(...args,start+17*3600000)})}};
  const [etf,chips,div]=['etf','chips','div'].map(board=>withShared({},env,board));
  const args={symbols:[symbol],interval_unit:'Day',adjust_kind:'none',since_ts_millis:start,until_ts_millis:start+86399000};
  const [a,b]=await Promise.all([etf.call(BAR,args),chips.call(BAR,args)]);
  assert.equal(a.data.length,1);
  assert.deepEqual(a,b);
  const nav={etf_code:symbol,start_date:date,end_date:date};
  assert.deepEqual(await etf.pages(NAV,nav),await div.pages(NAV,nav));
  assert.deepEqual(calls,[CAL,BAR,NAV]);
  assert.equal(chips.stats[0].upstream,0);
  assert.equal(div.stats[0].upstream,0);
});

test('divergence reuses session data only within the remaining server TTL',async()=>{
  const html=await readFile(new URL('../../cases/etf-divergence/site/index.html',import.meta.url),'utf8');
  const code=html.match(/<script>([\s\S]+?)<\/script>/)[1];
  const saved=new Map();
  const sessionStorage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)};
  let now=1000,calls=0;
  const fetch=async()=>{
    calls++;
    return Response.json({source:{provider:'FtShare'},engine:{x:[1]}},{headers:{'cache-control':'private, max-age=120',age:'110'}});
  };
  async function visit(){
    const window={};
    runInNewContext(code,{sessionStorage,Date:{now:()=>now},fetch,window,Response,AbortSignal});
    const response=await window.ftInitialFetch('/api/divergence/charts');
    assert.equal((await response.json()).engine.x.length,1);
  }
  await visit();now+=9000;await visit();assert.equal(calls,1);
  now+=1000;await visit();assert.equal(calls,2);
});

test('sector desktop chapters resolve to sections and mobile uses a labelled dropdown',async()=>{
  const {addSiteNavigation}=await import('../lib/site-navigation.mjs');
  const source=await readFile(new URL('../../cases/sector-flow/frontend/index.html',import.meta.url),'utf8');
  const html=addSiteNavigation(source,'sector-flow',[{kind:'local',id:'sector-flow',entry:'/cases/sector-flow/',title:'板块资金动向'}],'sector-flow');
  const nav=html.match(/<nav class="sector-chapters"[\s\S]*?<\/nav>/)[0];
  const ids=[...nav.matchAll(/href="#([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,5);
  for(const id of ids)assert.ok(source.includes('id="'+id+'"'));
  const js=await readFile(new URL('../../site/navigation.js',import.meta.url),'utf8');
  assert.match(js,/mobileIcon = '<span>金融案例<\/span>/);
});

test('chips only reads allowlisted projections and rejects incomplete coverage',async()=>{
  const {chipDaily}=await import('../lib/chips-display.mjs');
  const file='us-example.json';
  const doc={funds:{NVDA:[]}};
  const env={ASSETS:{fetch:()=>new Response(null,{status:404})},
    FTSHARE_CACHE:{get:async()=>({schema:1,files:{[file]:doc}})}};
  const read=(name,method='GET')=>chipDaily(new Request('https://example.org/chips/'+name,{method}),env,{},'/chips/'+name);
  assert.equal((await read(file)).status,404);
  doc.funds.NVDA=Array.from({length:460},()=>({close:1}));
  assert.equal((await read(file)).status,200);
  assert.equal((await read(file,'HEAD')).body,null);
  assert.equal((await read(file,'POST')).status,405);
  assert.equal((await read('other.json')).status,404);
  doc.funds.extra=[];
  assert.equal((await read(file)).status,404);
});
