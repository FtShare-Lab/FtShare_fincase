import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {collect,project,candles} from './collect.mjs';
import {createRadarServer} from './server.mjs';

const date='2024-01-05', symbol='600000.SH';
const record={date,stock_code:'600000',stock_name:'样例',pattern:'W底',status:'candidate',direction:'bullish',
  confidence:0.75,start_time:date+' 10:00',end_time:date+' 14:45',extra:'discard'};
const end=Date.parse(date+'T15:00:00+08:00');
const bar={symbol,ts_millis_open:end-900000,ts_millis:end,open:2,high:3,low:1,close:2,volume:100};
async function folder(t){
  const dir=await mkdtemp(join(tmpdir(),'radar-test-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  return dir;
}
async function start(t,directory){
  const server=await createRadarServer(directory);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  return 'http://127.0.0.1:'+server.address().port;
}

test('project only display fields and reject malformed observations',()=>{
  assert(!('extra' in project([record],date)[0]));
  for(const bad of [{date:'bad'},{confidence:2},{image_hash:'../'},{direction:'other'}]){
    assert.throws(()=>project([{...record,...bad}],date));
  }
  assert.throws(()=>candles([bar,bar],symbol,date));
  assert.throws(()=>candles([{...bar,low:null}],symbol,date));
  assert.deepEqual(candles([bar],symbol,'2024-01-08'),[]);
});

test('collection is explicit, deduplicates stock requests and never sends credentials to the browser',async t=>{
  const directory=await folder(t);
  let calls=0;
  const key=randomUUID();
  const options={directory,key,intervalMs:0,fetcher:async(url,init)=>{
    calls++;
    assert.equal(init.headers.FTSHARE_API_KEY,key);
    assert.equal(new URL(url).searchParams.get('utm_source'),'ftshare_fincase');
    if(!url.includes('/mcp'))return Response.json({data:{pageNum:1,pages:1,total:2,records:[record,record]}});
    const {method,id}=JSON.parse(init.body);
    if(method==='notifications/initialized')return new Response(null,{status:204});
    return Response.json({id,result:method==='initialize'?{}:{structuredContent:{data:[bar]}}});
  }};
  await assert.rejects(collect(date,[],options));
  assert.equal(calls,0);
  const summary=await collect(date,['600000'],options);
  assert.equal(summary.charts,1);
  assert.equal(calls,4);
  await collect(date,['600000'],options);
  assert.equal(calls,4);
  assert(!(await readFile(join(directory,date+'.json'),'utf8')).includes(key));
  const origin=await start(t,directory),api=origin+'/api/kline-radar/';
  const snapshot=await (await fetch(api+'snapshot')).json();
  assert.equal(snapshot.rows.length,2);
  assert(!('bars' in snapshot));
  assert(!JSON.stringify(snapshot).includes(key));
  assert.equal((await (await fetch(api+'candles?date='+date+'&code=600000')).json()).rows[0].end,'15:00');
  for(const path of ['collect.mjs','server.mjs','data.mjs','README.md']){
    assert.equal((await fetch(origin+'/cases/kline-radar/'+path)).status,404);
  }
  assert.equal((await fetch(api+'snapshot?refresh=1')).status,404);
  assert.equal((await fetch(api+'snapshot',{method:'POST'})).status,405);
  assert.equal((await fetch(api+'snapshot',{headers:{Origin:'https://example.org'}})).status,403);
  assert.equal(calls,4);
});

test('serve only the three most recent saved trading dates and handle empty storage',async t=>{
  const directory=await folder(t);
  const first=await start(t,directory);
  const route='/api/kline-radar/snapshot';
  assert.deepEqual((await (await fetch(first+route)).json()).dates,[]);
  const dates=['2024-01-08','2024-01-05','2024-01-04','2024-01-03'];
  for(const day of dates)await writeFile(join(directory,day+'.json'),JSON.stringify({date:day,rows:[],images:[],bars:{}}));
  const origin=await start(t,directory);
  assert.deepEqual((await (await fetch(origin+route)).json()).dates,dates.slice(0,3));
  assert.equal((await fetch(origin+route+'?date='+dates[3])).status,404);
  assert.equal((await fetch(origin+route+'?date='+dates[2])).status,200);
});
