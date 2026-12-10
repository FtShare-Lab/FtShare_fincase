import assert from 'node:assert/strict';
import test from 'node:test';
import engine from '../frontend/engine.js';

test('原版默认参数、每日权重与区间', () => {
  // 人工构造的常价输入，可手算累计权重。
  const bars = ['2020-01-02','2020-01-03'].map(date => ({date,open:10,high:10,low:10,close:10,volume:100}));
  const result = engine.computeChipDensity(bars);
  assert.equal(result.bins, 80);
  assert.equal(result.params.decay, 0.02);
  assert.equal(result.metrics[1].mass, 198);
  for (const [i, m] of result.metrics.entries()) {
    assert.equal(Math.max(...result.density[i]), 1);
    assert.ok(m.p10 <= m.avgCost && m.avgCost <= m.p90);
    assert.equal(m.concentration90, (m.p90-m.p10)/(m.p90+m.p10));
  }
});

const sample = Array.from({length:692}, (_,i) => {
  const close=100+Math.sin(i/12)*3;
  const date=new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10);
  return {date,open:close-0.25,high:close+1,low:close-1,close,volume:100+i};
});

test('变价序列逐日守恒、衰减、价格分箱与归一化', () => {
  const result=engine.computeChipDensity(sample);
  assert.equal(result.priceCenters.length,80);
  assert.equal(result.priceEdges.length,81);
  assert.equal(result.priceMin,Math.min(...sample.map(b=>b.low)));
  assert.equal(result.priceMax,Math.max(...sample.map(b=>b.high)));
  let mass=0;
  for(const [i,b] of sample.entries()){
    const kernel=engine.dayKernel(b.high,b.low,b.close,b.volume,result);
    assert.ok(kernel.every(v=>Number.isFinite(v) && v>=0));
    assert.ok(Math.abs(kernel.reduce((a,v)=>a+v,0)-b.volume)<1e-8);
    mass=mass*0.98+b.volume;
    assert.ok(Math.abs(result.metrics[i].mass-mass)<1e-8);
    assert.equal(result.dates[i],b.date);
    assert.ok(result.density[i].every(v=>v>=0 && v<=1));
    assert.equal(Math.max(...result.density[i]),1);
  }
  assert.deepEqual(engine.computeChipDensity(sample),result);
});

test('单档、零成交日和零衰减', () => {
  const rows=[sample[0],{...sample[1],volume:0},sample[2]];
  const flat=engine.computeChipDensity(rows,{bins:1,decay:0});
  assert.deepEqual(flat.metrics.map(m=>m.mass),[100,100,202]);
  assert.ok(flat.density.every(row=>row.length===1 && row[0]===1));
  assert.ok(engine.computeChipDensity(rows,{decay:0.1}).metrics[2].mass<202);
});

test('坏行、重复交易日、乱序与非法输入', () => {
  const result=engine.normalizeBars([sample[2],{date:'bad'},sample[0],sample[2]]);
  assert.deepEqual(result.bars,[sample[0],sample[2]]);
  assert.equal(result.duplicates,1);
  assert.equal(result.skipped,1);
  assert.throws(()=>engine.normalizeBars(null),TypeError);
  assert.throws(()=>engine.computeChipDensity([]));
  for(const params of [{bins:0},{bins:2.5},{decay:1},{decay:-0.1}])
    assert.throws(()=>engine.computeChipDensity(sample,params));
});

test('高斯权重、筹码峰、获利比例和分位档使用明确预期值', () => {
  const bar={date:'2025-01-02',open:3,high:9,low:1,close:2,volume:100};
  const result=engine.computeChipDensity([bar],{bins:4});
  assert.deepEqual(result.priceEdges,[1,3,5,7,9]);
  const expected=[Math.exp(-1/8),1,Math.exp(-1/8),Math.exp(-1/2)];
  result.density[0].forEach((weight,i)=>assert.ok(Math.abs(weight-expected[i])<1e-12));
  const peak=result.density[0].indexOf(1);
  assert.equal(result.priceCenters[peak],4);
  const {p10,p90,profitRatio}=result.metrics[0];
  assert.deepEqual([p10,p90],[2,8]);
  assert.ok(Math.abs(profitRatio-expected[0]/expected.reduce((sum,w)=>sum+w))<1e-12);
  const kernel=engine.dayKernel(4.5,3.5,4,100,result);
  assert.ok(Math.abs(kernel[0]/kernel[1]-Math.exp(-1/2))<1e-12);
});
