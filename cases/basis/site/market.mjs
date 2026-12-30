import { instruments } from './instruments.mjs';

const el = id => document.getElementById(id);
const root = el('basis-chart');
const cards = new Map();
const snapshots = new Map();
const pending = new Set();
let selected = '000300.SH';
let range = 'daily';
let chart;

function number(value, digits = 2, signed = false) {
  if (!Number.isFinite(value)) return '—';
  const prefix = signed && value > 0 ? '+' : '';
  return prefix + value.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function withUnit(value, unit, digits, signed = false) {
  return Number.isFinite(value) ? number(value, digits, signed) + unit : '—';
}

function spreadValue(value) {
  return value === 0 ? '约 0.0' : number(value, 1, true);
}

function spreadState(value) {
  if (!Number.isFinite(value)) return '';
  if (value < 0) return '贴水';
  if (value > 0) return '升水';
  return '近乎平水';
}

function showSpread(element, value, includePoints = false) {
  const state = spreadState(value);
  element.dataset.spread = state;
  element.textContent = includePoints && state ? state + ' ' + spreadValue(value) + ' 点' : state;
}

function drawSpark(svg, rows) {
  const values = rows.slice(-20).map(row => row[2]);
  const valid = values.filter(Number.isFinite);
  if (!valid.length) return;
  const low = Math.min(...valid);
  const high = Math.max(...valid);
  const points = [];
  let previous = false;
  values.forEach((value, index) => {
    if (Number.isFinite(value)) {
      const x = 2 + 96 * index / Math.max(values.length - 1, 1);
      const y = high === low ? 15 : 27 - 24 * (value - low) / (high - low);
      points.push((previous ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1));
    }
    previous = Number.isFinite(value);
  });
  svg.firstElementChild.setAttribute('d', points.join(' '));
}

function addCard(code, { name, contract }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'market-tile';
  button.setAttribute('aria-pressed', String(code === selected));
  button.innerHTML = '<span class="market-head"><strong></strong><span class="market-code"></span></span>' +
    '<span class="market-body"><span class="market-value">—</span>' +
    '<svg aria-hidden="true" viewBox="0 0 100 30" preserveAspectRatio="none"><path fill="none" stroke="currentColor" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg></span>' +
    '<span class="spread-tag card-spread"></span>';
  button.querySelector('strong').textContent = name;
  button.querySelector('.market-code').textContent = contract;
  button.addEventListener('click', () => {
    selected = code;
    for (const [id, card] of cards) card.setAttribute('aria-pressed', String(id === selected));
    if (!snapshots.has(code) && !pending.has(code)) load(code);
    render();
  });
  cards.set(code, button);
  el('instruments').append(button);
}

function metric(id, value, unit) {
  const cell = el(id);
  cell.textContent = value;
  if (value === '—') return;
  const small = document.createElement('small');
  small.textContent = unit;
  cell.append(small);
}

function showRecent(rows) {
  el('recent').replaceChildren(...rows.slice(-5).reverse().map(([date, close, annual, spread, change]) => {
    const tr = document.createElement('tr');
    const cells = [date, withUnit(annual, '%', 2), '',
      withUnit(close, ' 点', 1), withUnit(change, ' 个百分点', 2, true)];
    for (const value of cells) tr.insertCell().textContent = value;
    showSpread(tr.cells[2], spread, true);
    if (!Number.isFinite(spread)) tr.cells[2].textContent = '—';
    return tr;
  }));
}

function colors() {
  const css = getComputedStyle(root);
  const get = name => css.getPropertyValue('--desk-' + name).trim();
  return {
    color: [get('blue'), get('chart-close'), get('chart-bars')],
    textStyle: { color: get('muted') },
    legend: { textStyle: { color: get('muted') } },
    tooltip: { backgroundColor: get('paper'), borderColor: get('line'), textStyle: { color: get('ink') } },
    xAxis: { axisLabel: { color: get('muted') }, axisLine: { lineStyle: { color: get('line') } } },
    yAxis: [{ axisLabel: { color: get('muted') }, splitLine: { lineStyle: { color: get('line'), type: 'dashed' } } },
      { axisLabel: { color: get('muted') } }]
  };
}

function drawChart(rows) {
  chart.setOption({
    animation: false,
    legend: { left: 'center', top: 1, itemWidth: 15, itemHeight: 6, itemGap: 12, textStyle: { fontSize: 11 } },
    tooltip: { trigger: 'axis', confine: true },
    grid: { left: 7, right: 7, top: 34, bottom: 46, containLabel: true },
    xAxis: { type: 'category', data: rows.map(row => row[0]), axisTick: { show: false }, axisLabel: { hideOverlap: true, fontSize: 10 } },
    yAxis: [
      { type: 'value', splitNumber: 4, axisLabel: { formatter: '{value}%', fontSize: 10 } },
      { type: 'value', scale: true, splitNumber: 4, splitLine: { show: false }, axisLabel: { fontSize: 10 } }
    ],
    dataZoom: [{ type: 'inside' }, { type: 'slider', height: 15, bottom: 9, showDataShadow: false, brushSelect: false }],
    series: [
      { name: '年化基差', type: 'line', showSymbol: false, connectNulls: false, lineStyle: { width: 2.4 },
        areaStyle: { opacity: 0.065 }, data: rows.map(row => row[2]), tooltip: { valueFormatter: v => withUnit(v, '%', 2) } },
      { name: '指数点位', type: 'line', yAxisIndex: 1, showSymbol: false, connectNulls: false, lineStyle: { type: 'dashed', width: 1.8 },
        data: rows.map(row => row[1]), tooltip: { valueFormatter: v => withUnit(v, ' 点', 1) } },
      { name: '两日变化', type: 'bar', barMaxWidth: 8, itemStyle: { opacity: 0.55 },
        data: rows.map(row => row[4]), tooltip: { valueFormatter: v => withUnit(v, ' 个百分点', 2, true) } }
    ]
  }, { notMerge: true });
  chart.setOption(colors());
}

function render() {
  const { name, contract } = instruments[selected];
  const data = snapshots.get(selected);
  const loading = pending.has(selected);
  el('detail-code').textContent = contract + ' · ' + selected;
  el('detail-title').textContent = name + ' 基差走势';
  el('recent-name').textContent = name + ' · 最近 5 个交易日';
  const [, close, annual, spread, change] = data?.daily.at(-1) ?? [];
  const previous = data?.daily.at(-2)?.[3];
  metric('annual', number(annual), '%');
  metric('close', number(close, 1), '点');
  metric('change', number(change, 2, true), '个百分点');
  metric('spread', spreadValue(spread), '点');
  showSpread(el('spread-state'), spread);
  el('spread').dataset.spread = spreadState(spread);
  el('spread-previous').textContent = Number.isFinite(previous) ? '上日 ' + spreadValue(previous) + ' 点' : '';
  el('as-of').textContent = data?.date ?? (loading ? '加载中' : '暂无数据');
  root.setAttribute('aria-busy', String(loading));
  el('chart-status').hidden = Boolean(data && chart);
  el('chart-status').textContent = data ? '图表暂不可用' : loading ? '正在加载行情' : '行情暂不可用，点选指数重试';
  showRecent(data?.daily ?? []);
  if (!data) {
    chart?.clear();
    el('coverage').textContent = '—';
    el('factor-coverage').textContent = '';
    return;
  }
  let rows = range === 'monthly' ? data.monthly : data.daily;
  if (range === '20' || range === '60') rows = rows.slice(-Number(range));
  el('coverage').textContent = rows[0][0] + ' 至 ' + rows.at(-1)[0] + ' · ' + (range === 'monthly' ? '月末采样（当月截至最新交易日）' : rows.length + ' 个交易日');
  el('factor-coverage').textContent = '年化基差覆盖始于 ' + data.coverage;
  if (chart) drawChart(rows);
}

async function load(code) {
  pending.add(code);
  const card = cards.get(code);
  try {
    const response = await fetch('/api/basis/charts?index=' + encodeURIComponent(code));
    if (!response.ok) throw Error();
    const data = await response.json();
    if (!data.daily?.length || !data.monthly?.length) throw Error();
    snapshots.set(code, data);
    card.querySelector('.market-value').textContent = withUnit(data.daily.at(-1)[2], '%', 2);
    showSpread(card.querySelector('.card-spread'), data.daily.at(-1)[3], true);
    card.title = '数据截至 ' + data.date;
    drawSpark(card.querySelector('svg'), data.daily);
  } catch {
    card.querySelector('.market-value').textContent = '暂无数据';
    card.title = '点选重试';
  } finally {
    pending.delete(code);
    if (code === selected) render();
  }
}

for (const [code, profile] of Object.entries(instruments)) addCard(code, profile);
if (globalThis.echarts) {
  chart = globalThis.echarts.init(root);
  new ResizeObserver(() => chart.resize()).observe(root);
  window.addEventListener('ftshare:theme-change', () => {
    if (snapshots.has(selected)) chart.setOption(colors());
  });
}
for (const button of el('ranges').querySelectorAll('button')) {
  button.addEventListener('click', () => {
    range = button.dataset.range;
    for (const item of button.parentNode.children) item.setAttribute('aria-pressed', String(item === button));
    render();
  });
}
const requests = Object.keys(instruments).map(load);
render();
await Promise.all(requests);
