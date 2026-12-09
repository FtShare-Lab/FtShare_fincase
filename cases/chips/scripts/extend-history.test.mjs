import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {closedDateBound,extend} from './extend-history.mjs';

test('同一时刻按上海、香港和纽约各自收盘进度限制查询', () => {
  const evening=new Date('2025-07-03T18:00:00+08:00');
  assert.equal(closedDateBound('Asia/Shanghai',evening),'2025-07-03');
  assert.equal(closedDateBound('Asia/Hong_Kong',evening),'2025-07-03');
  assert.equal(closedDateBound('America/New_York',evening),'2025-07-02');
  assert.equal(closedDateBound('America/New_York',new Date('2025-07-04T05:00:00+08:00')),'2025-07-03');
});

test('市场休市时仅复核尾部，重复运行保留快照，历史修订触发回补', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'chip-history-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const dir=path.join(root,'preview','chips');
  await fs.mkdir(dir,{recursive:true});
  const file='us-example.json', dst=path.join(dir,file);
  const bars=[];
  for(let day=new Date('2023-06-01');day<=new Date('2025-07-03');day.setUTCDate(day.getUTCDate()+1)){
    if([0,6].includes(day.getUTCDay()))continue;
    bars.push({date:day.toISOString().slice(0,10),open:9,high:11,low:8,close:10,volume:100});
  }
  const snapshot={source:'ft_v1_eastmoney_us_stock_daily_ohlc',adjust:'forward',funds:{NVDA:bars}};
  const original=JSON.stringify(snapshot);
  await fs.writeFile(dst,original);
  const calls=[];
  const api={async pages(source,args){
    assert.equal(source,snapshot.source);
    assert.equal(args.stock_code,'NVDA');
    assert.equal(args.end_date,undefined);
    calls.push(args.start_date);
    const rows=[...bars,{...bars.at(-1),date:'2025-07-07'}];
    return rows.filter(b=>b.date>=args.start_date).map(b=>({...b,code:'NVDA',fqt:1,klt:101}));
  }};
  const settings={root,now:new Date('2025-07-05T07:00:00+08:00')};
  await extend(file,api,settings);
  await extend(file,api,settings);
  const tail=bars.at(-5).date;
  assert.deepEqual(calls,[tail,tail]);
  assert.equal(await fs.readFile(dst,'utf8'),original);
  bars.at(-2).volume+=10;
  await extend(file,api,settings);
  assert.deepEqual(calls.slice(2),[tail,bars[0].date]);
  assert.deepEqual(JSON.parse(await fs.readFile(dst)).funds.NVDA,bars);
});

test('节假日取日历最近交易日，美股保留查询上界', async () => {
  const {latestTradingDate}=await import('./scheduled-update.mjs');
  const api={async call(tool,query){
    assert.equal(tool,'ft_v1_time_trading_calendar');
    assert.equal(query.end_date,20251003);
    assert.equal(query.market,'cn');
    return {data:[{trade_dates:[20250930,20250929]}]};
  }};
  assert.equal(await latestTradingDate(api,'cn','2025-10-03'),'2025-09-30');
  assert.equal(await latestTradingDate(api,'us','2025-07-04'),null);
});
