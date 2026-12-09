import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

// Daily net amounts by order size. These rows have no price-bin dimension.
export async function collectOrderFlow(directory, api) {
  const name='order-flow.json';
  let prior={funds:{}};
  try { prior=JSON.parse(await fs.readFile(path.join(directory,name),'utf8')); }
  catch(error){ if(error.code!=='ENOENT') throw error; }
  const funds={...prior.funds};
  for(const [filename,tool,large,small] of [
    ['snapshot.json','ft_v1_eastmoney_etf_flow','l_net','s_net'],
    ['a-example.json','ft_v1_eastmoney_stock_flow','large_net','small_net']
  ]){
    const prices=JSON.parse(await fs.readFile(path.join(directory,filename),'utf8')).funds;
    for(const [symbol,bars] of Object.entries(prices)){
      const saved=funds[symbol]?.days??{};
      const latest=Object.keys(saved).sort().at(-1);
      const end=bars.at(-1).date;
      const start=latest ? bars.filter(b=>b.date<=latest).slice(-5)[0]?.date??bars[0].date : bars[0].date;
      const code=symbol.split('.')[0];
      const rows=await api.pages(tool,{symbol:code,start_date:start.replaceAll('-',''),end_date:end.replaceAll('-','')},100);
      const days={...saved};
      const dates=new Set();
      for(const row of rows){
        const date=row.trade_date.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
        assert.equal(row.code,code);
        assert(date>=start && date<=end && !dates.has(date));
        dates.add(date);
        const number=k=>{
          const raw=row[k];
          if(raw==null || String(raw).trim()==='')return null;
          const n=Number(raw);assert(Number.isFinite(n),symbol+' 分单金额异常');return n;
        };
        days[date]={large:number(large),small:number(small)};
      }
      funds[symbol]={source:tool,days};
      const valid=Object.keys(days).filter(d=>days[d].large!==null || days[d].small!==null).sort();
      console.log(symbol,'分单覆盖',valid.length,valid[0],valid.at(-1));
    }
  }
  return JSON.stringify(prior.funds)===JSON.stringify(funds)?null:{unit:'CNY',funds,collectedAt:new Date().toISOString()};
}
