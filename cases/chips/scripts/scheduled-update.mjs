import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {closedDateBound, extend} from './extend-history.mjs';
import {createFTShare} from '../../etf/src/server/ftshare.js';
import {loadAPIKey} from '../../etf/scripts/lib/key.mjs';

// Mac launchd coalesces missed calendar events. Resolve the latest due slot
// separately per market so a wake-up never dispatches the wrong market.
export const schedules = [
  {market:'us', zone:'America/New_York', weekdays:[2,3,4,5,6], hours:[7,9], files:['us-example.json']},
  {market:'cn', zone:'Asia/Shanghai', weekdays:[1,2,3,4,5], hours:[17,21], files:['snapshot.json','a-example.json','order-flow.json']},
  {market:'hk', zone:'Asia/Hong_Kong', weekdays:[1,2,3,4,5], hours:[18,21], files:['hk-example.json']}
];
export function latestSlot(schedule, now) {
  const localDay=new Date(+now+8*3600000);
  for(let back=0;back<7;back++){
    const day=new Date(+localDay-back*86400000);
    if(!schedule.weekdays.includes(day.getUTCDay()))continue;
    for(const hour of [...schedule.hours].reverse()){
      const slot=new Date(day.toISOString().slice(0,10)+'T'+String(hour).padStart(2,'0')+':30:00+08:00');
      if(slot<=now)return slot;
    }
  }
}

async function readJson(filename,fallback){
  try{return JSON.parse(await fs.readFile(filename,'utf8'));}
  catch(error){if(error.code==='ENOENT')return fallback;throw error;}
}
export async function latestTradingDate(api, market, bound){
  if(market==='us')return null;
  const start=new Date(Date.parse(bound)-21*86400000).toISOString().slice(0,10);
  const asNumber=date=>Number(date.replaceAll('-',''));
  try{
    const result=await api.call('ft_v1_time_trading_calendar',{
      market,start_date:asNumber(start),end_date:asNumber(bound)
    });
    const payload=Array.isArray(result.data)?result.data[0]:result.data;
    const dates=payload.trade_dates.map(d=>String(d).replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'));
    if(!dates.length || !dates.every(d=>/^\d{4}-\d\d-\d\d$/.test(d)&&d>=start&&d<=bound))throw Error('日历覆盖不完整');
    return dates.sort().at(-1);
  }catch(error){
    console.warn(market,'日历不可用，按接口实际完整日线核对',error.message);
    return null;
  }
}
async function latestDates(dir,file){
  const snap=await readJson(path.join(dir,file),{funds:{}});
  if(file!=='order-flow.json')return Object.values(snap.funds).map(rows=>rows.at(-1)?.date);
  // All seven series must cover the date, including both order-size fields.
  const prices=await Promise.all(['snapshot.json','a-example.json'].map(f=>readJson(path.join(dir,f),{funds:{}})));
  return prices.flatMap(p=>Object.keys(p.funds)).map(s=>
    Object.entries(snap.funds[s]?.days??{}).filter(([,v])=>v.large!=null&&v.small!=null).map(([d])=>d).sort().at(-1));
}
export async function updateDue(root,api,now=new Date()){
  const dir=path.join(root,'preview','chips');
  const statePath=path.join(root,'last-slots.json');
  const state=await readJson(statePath,{});
  const failures=[];
  for(const schedule of schedules){
    const slot=latestSlot(schedule,now), slotKey=slot.toISOString();
    const due=schedule.files.filter(file=>!state[file] || state[file]<slotKey);
    if(!due.length)continue;
    const bound=closedDateBound(schedule.zone,slot);
    const tradingDay=await latestTradingDate(api,schedule.market,bound);
    const target=tradingDay ?? bound;
    for(const file of due){
      for(const [attempt,delay] of [0,60000,120000].entries()){
        if(delay)await sleep(delay);
        try{
          const before=await latestDates(dir,file);
          const count=file==='order-flow.json'?7:file==='snapshot.json'?5:file==='a-example.json'?2:1;
          if(before.length!==count || !before.every(d=>d && d>=target)){
            await extend(file,api,{root,now:slot,through:target});
          }
          const after=await latestDates(dir,file);
          if(after.length!==count || after.some(d=>!d))throw Error('快照覆盖不足');
          console.log(new Date().toISOString(),file,'查询上界',bound,'日历确认交易日',tradingDay ?? '未确认','各标的有效日期',after.join(','));
          state[file]=slotKey;
          await fs.writeFile(statePath+'.tmp',JSON.stringify(state),{mode:0o600});
          await fs.rename(statePath+'.tmp',statePath);
          break;
        }catch(error){
          console.error(new Date().toISOString(),file,'第',attempt+1,'次失败',error.code??'',error.message);
          if(attempt===2)failures.push(file);
        }
      }
    }
  }
  if(failures.length)throw Error('采集失败 '+failures.join(', '));
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  process.umask(0o077);
  const root=fileURLToPath(new URL('../.local/',import.meta.url));
  const key=await loadAPIKey();
  if(!key)throw Error('FtShare 密钥未配置');
  try{await updateDue(root,createFTShare(key));}
  catch(error){console.error(error.message);process.exitCode=1;}
  const config=await readJson(path.join(root,'review-publish.json'),null);
  if(config){
    const {publishReview}=await import('./publish-review.mjs');
    for(const delay of [0,60000,120000]){
      if(delay)await sleep(delay);
      try{await publishReview(root,config);break;}
      catch(error){
        console.error('筹码测试站同步失败',error.message);
        if(delay===120000)process.exitCode=1;
      }
    }
  }
}
