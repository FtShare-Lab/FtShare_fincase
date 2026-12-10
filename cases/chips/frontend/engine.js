/**
 * chips.js — 筹码分布（价格成交量密度）近似算法
 * ------------------------------------------------------------------
 * 输入：日线 OHLCV（`[{date, open, high, low, close, volume}]`，按日期升序）
 * 输出：date × price 的密度矩阵（每日行归一化到 0..1），用于与 K 线同 grid 叠加的热力图。
 *
 * 算法（对齐 t1 方案的 min 规格）：
 *   1. 价格轴：priceMin = min(low)，priceMax = max(high)，等分 bins 个 bin，
 *      bin j 覆盖 [priceMin + j*binWidth, priceMin + (j+1)*binWidth)。
 *   2. 每日一个"成交量核"：典型价 center = (high + low + close) / 3，
 *      sigma = max((high - low) / 2, binWidth)，对每个 bin 中心取高斯权重
 *      w_j = exp(-0.5 * ((center_j - center) / sigma)^2)，归一化后乘 volume，
 *      使当日核质量之和恰为 volume（volume 守恒，不假设换手率/流通股本）。
 *   3. 累计：chips = (1 - decay) * chips + kernel，decay 默认 0.02（每根日线）。
 *   4. 当日密度 density = chips / max(chips)（行最大值为 1，便于热力图着色）。
 *
 * 免责：这是"成交量核算近似"，用日线 OHLCV 反推筹码价格分布，
 *       不等于真实股东成本分布（真实成本需要逐笔成交与持仓数据）。
 *
 * 零依赖、无构建：浏览器 `<script src="js/chips.js">` 得到 `window.ChipEngine`，
 * 并挂 `window.computeChipDensity` 别名；Node 下 `require('./js/chips.js')`。
 *
 * @version 1.0.0
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ChipEngine = api;
    // 与前端 t3 约定一致的全局别名（已存在时不覆盖）
    if (typeof root.computeChipDensity !== 'function') {
      root.computeChipDensity = api.computeChipDensity;
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '1.0.0';
  var DEFAULTS = { bins: 80, decay: 0.02 };

  function isFiniteNumber(x) {
    return typeof x === 'number' && Number.isFinite(x);
  }

  function toNumber(x) {
    if (typeof x === 'number') return x;
    if (typeof x === 'string' && x.trim() !== '') return Number(x);
    return NaN;
  }

  /** 严格校验 YYYY-MM-DD（含日历有效性，避免 2026-13-99 这类脏数据破坏排序） */
  function isValidIsoDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  /**
   * 规范化 bars：只保留结构合法且 OHLCV 有限的记录，按日期升序。
   * 非法行跳过并计数（不静默）；重复日期保留首条并计数。
   * @param {Array<Object>} bars
   * @returns {{bars: Array<Object>, skipped: number, duplicates: number}}
   */
  function normalizeBars(bars) {
    if (!Array.isArray(bars)) throw new TypeError('bars 必须是数组');
    var out = [];
    var seen = Object.create(null);
    var skipped = 0;
    var duplicates = 0;

    for (var i = 0; i < bars.length; i++) {
      var b = bars[i];
      if (!b || typeof b !== 'object') { skipped++; continue; }
      var date = typeof b.date === 'string' ? b.date.trim() : '';
      var o = toNumber(b.open), h = toNumber(b.high), l = toNumber(b.low), c = toNumber(b.close), v = toNumber(b.volume);
      if (!isValidIsoDate(date) ||
          !isFiniteNumber(o) || !isFiniteNumber(h) || !isFiniteNumber(l) || !isFiniteNumber(c) || !isFiniteNumber(v) ||
          l <= 0 || h < l || h < Math.max(o, c) || l > Math.min(o, c) || v < 0) {
        skipped++;
        continue;
      }
      if (seen[date]) { duplicates++; continue; }
      seen[date] = true;
      out.push({ date: date, open: o, high: h, low: l, close: c, volume: v });
    }

    if (out.length === 0) throw new Error('bars 中没有可用的 OHLCV 记录');
    out.sort(function (a, b2) { return a.date < b2.date ? -1 : a.date > b2.date ? 1 : 0; });
    return { bars: out, skipped: skipped, duplicates: duplicates };
  }

  /**
   * 价格轴：等分 bins 个区间。
   * 价格完全不波动（high === low）时给一个极小 padding，避免 binWidth = 0。
   * @returns {{priceMin:number, priceMax:number, binWidth:number, bins:number,
   *            priceEdges:number[], priceCenters:number[]}}
   */
  function priceGrid(bars, bins) {
    var lo = Infinity, hi = -Infinity;
    for (var i = 0; i < bars.length; i++) {
      if (bars[i].low < lo) lo = bars[i].low;
      if (bars[i].high > hi) hi = bars[i].high;
    }
    var span = hi - lo;
    if (!(span > 0)) {
      var pad = Math.max(Math.abs(hi) * 1e-6, 1e-4);
      lo -= pad / 2;
      hi += pad / 2;
      span = hi - lo;
    }
    var binWidth = span / bins;
    var priceEdges = new Array(bins + 1);
    var priceCenters = new Array(bins);
    for (var j = 0; j <= bins; j++) priceEdges[j] = lo + j * binWidth;
    for (var k = 0; k < bins; k++) priceCenters[k] = (priceEdges[k] + priceEdges[k + 1]) / 2;
    // 让最右边界严格等于 max(high)，消除浮点累加误差
    priceEdges[bins] = hi;
    return {
      priceMin: lo,
      priceMax: hi,
      binWidth: binWidth,
      bins: bins,
      priceEdges: priceEdges,
      priceCenters: priceCenters
    };
  }

  /**
   * 单日成交量核：在 grid 上返回长度 bins 的权重数组，元素非负且总和 = volume。
   * sigma 下限取 binWidth，保证不会退化成单点脉冲（除非 bins === 1）。
   */
  function dayKernel(high, low, close, volume, grid) {
    var bins = grid.bins;
    var out = new Float64Array(bins);
    if (!(volume > 0)) return out;

    var center = (high + low + close) / 3;
    var sigma = Math.max((high - low) / 2, grid.binWidth);
    if (!(sigma > 0)) sigma = 1;

    var sumW = 0;
    var w = new Float64Array(bins);
    for (var j = 0; j < bins; j++) {
      var z = (grid.priceCenters[j] - center) / sigma;
      var val = Math.exp(-0.5 * z * z);
      w[j] = val;
      sumW += val;
    }
    // 典型价必落在价格轴内、且 sigma >= binWidth，故最近 bin 的权重 >= exp(-0.125)，sumW > 0
    var scale = volume / sumW;
    for (var m = 0; m < bins; m++) out[m] = w[m] * scale;
    return out;
  }

  function quantileFromChips(chips, centers, q, total) {
    var target = total * q;
    var acc = 0;
    for (var i = 0; i < chips.length; i++) {
      acc += chips[i];
      if (acc >= target) return centers[i];
    }
    return centers[centers.length - 1];
  }

  /**
   * 主函数：OHLCV → date × price 密度矩阵。
   * @param {Array<Object>} bars [{date,open,high,low,close,volume}]
   * @param {{bins?:number, decay?:number}} [opts] bins 默认 80，decay 默认 0.02
   * @returns {{dates:string[], priceMin:number, priceMax:number, binWidth:number, bins:number,
   *            density:number[][], priceEdges:number[], priceCenters:number[],
   *            metrics:Object[], params:Object}}
   */
  function computeChipDensity(bars, opts) {
    opts = opts || {};
    var bins = opts.bins === undefined ? DEFAULTS.bins : opts.bins;
    var decay = opts.decay === undefined ? DEFAULTS.decay : opts.decay;

    if (!Number.isInteger(bins) || bins < 1) throw new RangeError('bins 必须是 >=1 的整数');
    if (!isFiniteNumber(decay) || decay < 0 || decay >= 1) throw new RangeError('decay 必须在 [0,1) 内');

    var norm = normalizeBars(bars);
    var data = norm.bars;
    var grid = priceGrid(data, bins);

    var chips = new Float64Array(bins);
    var density = new Array(data.length);
    var metrics = new Array(data.length);
    var keep = 1 - decay;

    for (var i = 0; i < data.length; i++) {
      var bar = data[i];
      var kernel = dayKernel(bar.high, bar.low, bar.close, bar.volume, grid);
      for (var j = 0; j < bins; j++) chips[j] = chips[j] * keep + kernel[j];

      var rowMax = 0;
      var mass = 0;
      for (var k = 0; k < bins; k++) {
        if (chips[k] > rowMax) rowMax = chips[k];
        mass += chips[k];
      }
      var row = new Array(bins);
      for (var m = 0; m < bins; m++) row[m] = rowMax > 0 ? chips[m] / rowMax : 0;
      density[i] = row;

      // 指标：平均成本、获利盘比例、90% 筹码集中区间（价格用 bin 中心近似）
      var costSum = 0, profitMass = 0;
      for (var n = 0; n < bins; n++) {
        costSum += chips[n] * grid.priceCenters[n];
        if (grid.priceCenters[n] <= bar.close) profitMass += chips[n];
      }
      var avgCost = mass > 0 ? costSum / mass : bar.close;
      var p10 = quantileFromChips(chips, grid.priceCenters, 0.10, mass);
      var p90 = quantileFromChips(chips, grid.priceCenters, 0.90, mass);
      metrics[i] = {
        date: bar.date,
        close: bar.close,
        avgCost: avgCost,
        profitRatio: mass > 0 ? profitMass / mass : 0,
        p10: p10,
        p90: p90,
        concentration90: p90 + p10 > 0 ? (p90 - p10) / (p90 + p10) : 0,
        mass: mass
      };
    }

    return {
      dates: data.map(function (b) { return b.date; }),
      priceMin: grid.priceMin,
      priceMax: grid.priceMax,
      binWidth: grid.binWidth,
      bins: bins,
      density: density,
      priceEdges: grid.priceEdges,
      priceCenters: grid.priceCenters,
      metrics: metrics,
      params: {
        bins: bins,
        decay: decay,
        bars: data.length,
        skipped: norm.skipped,
        duplicates: norm.duplicates,
        kernel: 'truncated-gaussian(center=(H+L+C)/3, sigma=max((H-L)/2, binWidth))',
        version: VERSION
      }
    };
  }

  return {
    VERSION: VERSION,
    DEFAULTS: DEFAULTS,
    normalizeBars: normalizeBars,
    priceGrid: priceGrid,
    dayKernel: dayKernel,
    computeChipDensity: computeChipDensity
  };
});
