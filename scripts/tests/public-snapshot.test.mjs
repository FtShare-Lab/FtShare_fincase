import test from 'node:test';
import assert from 'node:assert/strict';
import {validate,compareBase,compareLive,singleFile} from '../check-public-snapshot.mjs';
const fixed=new Date('2026-12-15T12:00:00Z');
const date='2026-12-15';
const vix={schema:1,date,asOf:date+'T19:00:20.850+08:00',series:Object.fromEntries(
  ['sse50','csi300','csi500','csi1000','chinext','star50'].map(id=>[id,{value:18.109692,status:'ok',warning:id==='csi300'?'extrapolated_30d':null}]))};
const basis={schema:1,date,series:Object.fromEntries(['IH','IF','IC','IM'].map(id=>[id,{indexClose:3350,annualizedPct:-9.21,spreadPoints:-14.1,changePp:-0.32}]))};
const encode=v=>JSON.stringify(v,null,2);
test('accepts public snapshots and forbids missing, unknown, duplicate and future data',()=>{
  assert.deepEqual(validate('vix',encode(vix),fixed),vix);
  assert.deepEqual(validate('basis',encode(basis),fixed),basis);
  assert.throws(()=>validate('basis',encode({...basis,privatePath:'/not-public'}),fixed));
  assert.throws(()=>validate('vix',encode({...vix,series:{}}),fixed));
  assert.throws(()=>validate('basis',encode(basis).replace('"schema": 1','"schema":98,\n  "schema": 1'),fixed));
  assert.throws(()=>validate('vix',encode({...vix,asOf:date+'T21:00:00+08:00'}),fixed));
  assert.throws(()=>validate('vix',encode({...vix,series:{...vix.series,csi300:{value:0,status:'ok',warning:null}}}),fixed));
});
test('only one approved display file per PR',()=>{
  assert.deepEqual(singleFile(['A','data/public-snapshots/vix.json']),{kind:'vix',file:'data/public-snapshots/vix.json'});
  for(const bad of [['A','tmp.json'],['D','data/public-snapshots/basis.json'],['M','data/public-snapshots/basis.json','M','README.md'],
    ['A','data/public-snapshots/basis.json','A','data/public-snapshots/vix.json']])assert.throws(()=>singleFile(bad));
});
test('previous snapshot for date regression and duplicate check',()=>{
  assert.throws(()=>compareBase(vix,{date:'2026-12-16'}));
  assert.throws(()=>compareBase(vix,vix));
});
test('tests fixed public endpoints, validates all four series and rejects stale or unreviewed changes',async()=>{
  let calls=0;
  const source=async(url)=>{
    calls++;
    assert(new URL(url).hostname==='etf.jtxaionline.com');
    return Response.json({date,daily:[[date,3350,-9.21,-14.1,-0.32]]});
  };
  await compareLive('basis',basis,source);
  assert.equal(calls,4);
  await assert.rejects(compareLive('basis',{...basis,date:'2026-12-14'},source),/regression/);
  await assert.rejects(compareLive('basis',{...basis,series:{...basis.series,IH:{...basis.series.IH,indexClose:2}}},source),/manual review/);
  const vixLive=async()=>Response.json({asOf:date,series:Object.entries(vix.series).map(([id,row])=>({id,records:[{date,vix:row.value,status:row.status,warning:row.warning}]}))});
  await compareLive('vix',vix,vixLive);
});
