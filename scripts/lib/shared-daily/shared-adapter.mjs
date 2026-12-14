export const CAL='ft_v1_time_trading_calendar',SHARE='ft_v2_etf_share',NAV='ft_v2_etf_net_value',INDEX='ft_v1_index_candlesticks',BAR='ft_v2_etf_candlesticks_batch';
export function supported(name,a){
 const only=fields=>Object.keys(a).every(k=>fields.includes(k));
 if(name===CAL)return a.market==='cn'&&only(['market','start_date','end_date']);
 if(name===NAV||name===SHARE)return only(['start_date','end_date','etf_code',...(name===SHARE?['stati_perd']:[])])&&(name===NAV||a.stati_perd==='日');
 return (name===BAR||name===INDEX)&&a.interval_unit==='Day'&&a.adjust_kind==='none'&&
   only(['interval_unit','adjust_kind','limit','since_ts_millis','until_ts_millis',name===BAR?'symbols':'symbol'])&&
   (a.since_ts_millis+28800000)%86400000===0&&(a.until_ts_millis+28800000)%86400000===86399000;
}
export function withShared(direct,env,board){
 const stats=[];
 async function read(name,args){
  const answer=await env.SHARED.getByName('cn-day-v1').read(board,name,args);
  stats.push(answer.stats);
  return answer.data;
 }
 return {...direct,stats,
  async call(name,args){
   if([CAL,BAR,INDEX].includes(name)&&supported(name,args))return {data:await read(name,args)};
   return direct.call(name,args);
  },
  async pages(name,args,...opts){
   if([SHARE,NAV].includes(name)&&supported(name,args))return read(name,args);
   return direct.pages(name,args,...opts);
  }
 };
}
