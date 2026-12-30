const assert = (test, message = 'Invalid snapshot') => { if (!test) throw Error(message); };
assert.equal = (a,b,message) => assert(a===b,message);
assert.deepEqual = (a,b,message) => assert(JSON.stringify(a)===JSON.stringify(b),message);
const vix=['sse50','csi300','csi500','csi1000','chinext','star50'];
export const basisSource = 'ftshare-index-fut-depth';
const basis={IH:'000016.SH',IF:'000300.SH',IC:'000905.SH',IM:'000852.SH'};
const exact=(obj,keys)=>{
  assert(obj&&typeof obj==='object'&&!Array.isArray(obj),'Expected an object');
  assert.deepEqual(Object.keys(obj).sort(),[...keys].sort(),'Unexpected or missing fields');
};
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const inRange=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;

export function validate(kind,text,now=new Date()){
  assert(['vix','basis'].includes(kind));
  assert(new TextEncoder().encode(text).byteLength<=8192,'Snapshot exceeds the allowed size');
  const data=JSON.parse(text);
  assert.equal(text.trimEnd(),JSON.stringify(data,null,2),'Use canonical two-space JSON without duplicate fields');
  const ids=kind==='vix'?vix:Object.keys(basis);
  const fields = ['schema','date','series'];
  if (kind === 'vix') fields.push('asOf');
  if (kind === 'basis' && Object.hasOwn(data,'source')) {
    assert.equal(data.source, basisSource, 'Unknown basis source');
    fields.push('source');
  }
  exact(data,fields);
  const today=new Date(now.valueOf()+28800000).toISOString().slice(0,10);
  assert.equal(data.schema,1);
  assert(validDate(data.date)&&data.date<=today,'Invalid or future trading date');
  assert(![0,6].includes(new Date(data.date).getUTCDay()),'Weekend trading date');
  if(kind==='vix'){
    assert(typeof data.asOf==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?\+08:00$/.test(data.asOf)
      &&data.asOf.slice(0,10)===data.date&&Number.isFinite(Date.parse(data.asOf))&&Date.parse(data.asOf)<=now.valueOf(),'Invalid or future VIX source time');
  }
  exact(data.series,ids);
  for(const id of ids){
    const r=data.series[id];
    if(kind==='vix'){
      exact(r,['value','status','warning']);
      assert(inRange(r.value,0.000001,1000),'Invalid VIX value');
      assert.equal(r.status,'ok');
      assert([null,'extrapolated_30d'].includes(r.warning),'Unsupported VIX warning');
    }else{
      exact(r,['indexClose','annualizedPct','spreadPoints','changePp']);
      assert(inRange(r.indexClose,0.01,1000000),'Invalid index close');
      for(const k of ['annualizedPct','spreadPoints','changePp'])assert(inRange(r[k],-100000,100000),'Invalid basis value');
    }
  }
  return data;
}
export { basis, validDate };
