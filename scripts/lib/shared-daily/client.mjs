import {createFTShare} from '../../../cases/etf/src/server/ftshare.js';
import assert from 'node:assert/strict';
import {requestPacer} from '../../../cases/etf/scripts/lib/request-pacer.mjs';
import {readWithRetry} from '../../../cases/etf/scripts/lib/read-retry.mjs';
export function client(env) {
  const pacer=requestPacer();
  const gateway=createFTShare(env.FTSHARE_API_KEY,fetch,{onLimit:error=>pacer.defer(error.retryAfterMs??60000)});
  const call=(name,args)=>readWithRetry(()=>pacer.run(()=>gateway.call(name,args)));
  return {call,async pages(name,args) {
    const rows=[];
    for(let page=1;page<=30;page++) {
      const result=await call(name,{...args,page,page_size:200});
      assert(Array.isArray(result.data),'FtShare pagination returned invalid data');
      rows.push(...result.data);
      if(!result.metadata?.pagination?.has_more)return rows;
    }
    throw Error('FtShare pagination did not complete');
  }};
}
