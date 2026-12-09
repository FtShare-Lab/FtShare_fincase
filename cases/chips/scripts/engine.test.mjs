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
