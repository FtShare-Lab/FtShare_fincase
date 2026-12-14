import { compute } from './signal.mjs';
import { analyzeMarket } from './study.mjs';
import { drawSignalChart, drawFlowChart, drawEventBars, drawEventPath, resizeCharts } from './charts.mjs';

const pct = (v, d = 2) => Number.isFinite(v) ? (v * 100).toFixed(d) + '%' : '—';
const sgn = (v, d = 2) => Number.isFinite(v) ? `<span class="${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${v > 0 ? '+' : ''}${pct(v, d)}</span>` : '—';
const f2 = (v, d = 2) => Number.isFinite(v) ? v.toFixed(d) : '—';
const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

async function fetchMarket() {
  for (const delay of [0, 800, 1800]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const response = await (window.ftInitialFetch ?? fetch)('/api/divergence/charts');
      if (response.ok) return await response.json();
      if (response.status < 500 && response.status !== 408) break;
    } catch {
      // A transient network failure may interrupt the response body.
    }
  }
  throw new Error('行情快照暂不可用');
}

async function start() {
  const R = await fetchMarket();
  if (R.source?.provider !== 'FtShare' || !R.engine?.x?.length || !window.echarts) {
    throw new Error('行情或图表无法加载');
  }
  document.getElementById('market-status').textContent = 'FtShare ' + (R.source.kind === 'api' ? '行情' : '历史存档') +
    ' · ' + R.source.fundCount + ' 只 ETF · ' + (R.source.marketDate === R.source.flowDate ?
    '数据截至 ' + R.source.marketDate : '指数截至 ' + R.source.marketDate + ' · 净申赎截至 ' + R.source.flowDate);
  document.getElementById('coverage-status').textContent = R.source.reportedStart + ' 至 ' + R.source.marketDate + ' 共 ' + R.source.observedDays +
    ' 个交易日，其中 ' + R.source.completeDays + ' 天有完整的篮子净申赎数据，其余交易日留空。';
  renderMarket(R);
  document.getElementById('signal-pcf-source').hidden = !R.source.tools?.includes('ft_v1_etf_pcf_etf_pcf_download');
  document.getElementById('signal-calendar-source').hidden = !R.source.tools?.includes('ft_v1_time_trading_calendar');
  document.getElementById('signal-sources').hidden = false;
  document.getElementById('market-state').hidden = true;
}

function renderMarket(R) {
const E = R.engine, X = E.x, N = X.length;
/* ---------------- 导航 ---------------- */
const secs = [...document.querySelectorAll('main > section')], nav = document.getElementById('nav');
const chapterLinks = [...document.querySelectorAll('.ft-divergence-chapters a')];
const drawn = {};
function show(id) {
  secs.forEach(s => s.classList.toggle('on', s.id === id));
  for (const button of nav.children) {
    const selected = button.dataset.id === id;
    button.classList.toggle('on', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
  for (const link of chapterLinks) {
    if (link.hash === '#' + id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  try { localStorage.setItem('ftshare:etf-divergence-tab', id); } catch {}
  if (!drawn[id] && DRAW[id]) { DRAW[id](); drawn[id] = 1 }
  resizeCharts();
}
function selectTab(id, scroll = false) {
  const fragment = '#' + id;
  if (window.location.hash !== fragment) window.history.pushState(null, '', fragment);
  show(id);
  if (scroll) document.getElementById(id).scrollIntoView();
}
for (const section of secs) {
  const button = document.createElement('button');
  button.textContent = section.dataset.title;
  button.dataset.id = section.id;
  button.onclick = () => selectTab(section.id);
  nav.appendChild(button);
}
for (const link of chapterLinks) {
  link.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    selectTab(link.hash.slice(1), true);
  });
}

/* ---------------- 复现页 ---------------- */
const IDXN = {"000001": "上证指数", "000300": "沪深300", "000016": "上证50", "000905": "中证500", "000852": "中证1000", "399006": "创业板指", "000688": "科创50"};
const FLOWN = {all: "全部宽基 ETF", "沪深300": "仅沪深300 ETF", "中证A500": "仅 A500 ETF", "科创": "仅科创 ETF", "创业板": "仅创业板 ETF", "中证1000": "仅 1000 ETF", "中证500": "仅 500 ETF"};
const CTRL = [
  ['idx', '标的', IDXN, '000001'],
  ['flow', '资金口径', FLOWN, 'all'],
  ['year', '年份', {all: '全部', ...Object.fromEntries([...new Set(X.map(date => date.slice(0, 4)))].map(year => [year, year]))}, 'all'],
  ['cal', '口径', {dev: '背离口径', flow: '纯资金口径', price: '纯价格口径'}, 'dev'],
  ['w', '周期', {3: '滚动3D', 5: '滚动5D', 10: '滚动10D', 20: '滚动20D'}, '5'],
  ['q', '极端分位', {0.01: '1%', 0.025: '2.5%', 0.05: '5%', 0.1: '10%'}, '0.025'],
  ['mode', '分位方式', {full: '全样本（事后）', expanding: '扩展窗口（仅截至当日）'}, 'expanding'],
  ['L', '密度回看', {3: '近3交易日', 5: '近5交易日', 10: '近10交易日'}, '5'],
  ['trend', '事件卖出过滤', {1: '上证150日收益为正', 0: '不过滤'}, '1'],
  ['sign', '背离方向约束', {1: '资金与指数反向', 0: '不要求'}, '1'],
  ['count', '计数方式', {first: '每簇各等级首次达到', all: '全部信号日'}, 'first'],
];
function buildCtrl() {
  const common = document.getElementById('ctrl');
  const advanced = document.getElementById('advanced-ctrl');
  const commonKeys = new Set(['idx', 'flow', 'year', 'cal', 'w', 'q']);
  for (const [key, label, options, defaultValue] of CTRL) {
    const field = document.createElement('label');
    const select = document.createElement('select');
    field.textContent = label;
    select.id = 'c-' + key;
    for (const [value, text] of Object.entries(options)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      option.selected = value === defaultValue;
      select.appendChild(option);
    }
    select.onchange = drawRep;
    field.appendChild(select);
    (commonKeys.has(key) ? common : advanced).appendChild(field);
  }
  document.getElementById('reset-filters').onclick = () => {
    for (const [key, , , defaultValue] of CTRL) document.getElementById('c-' + key).value = defaultValue;
    drawRep();
  };
}
const opt = () => { const o = {}; CTRL.forEach(([k]) => o[k] = document.getElementById('c-' + k).value); o.w = +o.w; o.q = +o.q; o.L = +o.L; o.trend = o.trend === '1'; o.sign = o.sign === '1'; return o };
const LV = ['', '弱', '强', '超强'];
function fwdRet(P, i, h) { const a = i + 1, b = i + 1 + h; return b < N && P[a] != null && P[b] != null ? P[b] / P[a] - 1 : null }
function baseMean(P, h, from) { let s = 0, n = 0; for (let i = from; i < N; i++) { const r = fwdRet(P, i, h); if (r != null) { s += r; n++ } } return n ? s / n : null }
function drawRep() {
  const o = opt(), r = compute(E, o), P = r.P;
  const yr = o.year, inY = i => yr === 'all' || X[i].slice(0, 4) === yr;
  const groups = [
    ['背离买入信号', r.buy, r.B, '#cf454c', 0],
    ['保留卖出信号', r.keep, r.S, '#138d71', 180],
    ['取消卖出信号', r.cancel, r.S, '#7a8593', 180]
  ];
  const markers = groups.map(([label, flags, density, color, rotation]) => ({
    label, color, rotation,
    values: X.flatMap((date, i) => flags[i] && inY(i) && (o.count === 'all' || density.first[i]) ?
      [[date, P[i], density.lvl[i]]] : [])
  }));
  const range = yr === 'all' ? undefined : [X.find(inDate), X.findLast(inDate)];
  function inDate(date) { return date.startsWith(yr); }
  drawSignalChart({ dates: X, name: IDXN[o.idx], prices: P, markers, flows: r.F, ranks: r.pc,
    threshold: o.q, range });
  const calN = {dev: '背离', flow: '纯资金', price: '纯价格'}[o.cal];
  document.getElementById('rep-banner').innerHTML = `${calN}·滚动${o.w}D ${o.q * 100}%·${o.trend ? '趋势150日' : '无趋势过滤'}；${IDXN[o.idx]}；资金：${FLOWN[o.flow]}；${o.mode === 'full' ? '<b>全样本分位（事后视角）</b>' : '<b>扩展窗口分位（只用当时数据）</b>'}。颜色深浅与大小表示密度等级；当前按${o.count === 'first' ? '每簇各等级首次达到' : '全部信号日'}标注。`;
  // 事件表
  const rows = [], H = [5, 20, 60];
  const base = Object.fromEntries(H.map(h => [h, baseMean(P, h, 0)]));
  const addSide = (nm, arr, sd) => {
    const byC = {};
    for (let i = 0; i < N; i++) if (arr[i]) { const c = sd.cid[i]; (byC[c] = byC[c] || []).push(i) }
    Object.values(byC).forEach(ix => {
      const i = ix[0]; if (!inY(i)) return;
      rows.push({nm, i, days: ix.length, lvl: Math.max(...ix.map(k => sd.lvl[k])), R: r.R[i], F: r.F[i], f: H.map(h => fwdRet(P, i, h))});
    });
  };
  addSide('买入', r.buy, r.B);
  // 卖出簇按首日的过滤结果归类
  const byS = {}; for (let i = 0; i < N; i++) if (r.sell[i]) { const c = r.S.cid[i]; (byS[c] = byS[c] || []).push(i) }
  Object.values(byS).forEach(ix => { const i = ix[0]; if (!inY(i)) return; rows.push({nm: r.keep[i] ? '保留卖出' : '取消卖出', i, days: ix.length, lvl: Math.max(...ix.map(k => r.S.lvl[k])), R: r.R[i], F: r.F[i], f: H.map(h => fwdRet(P, i, h))}) });
  rows.sort((a, b) => a.i - b.i);
  let html = '<tr><th>簇首日</th><th>类型</th><th>天数</th><th>最高等级</th><th>' + o.w + '日涨跌</th><th>' + o.w + '日申购%</th>' + H.map(h => `<th>后${h}日</th><th>超额</th>`).join('') + '</tr>';
  rows.forEach(e => { html += `<tr><td>${X[e.i]}</td><td>${e.nm}</td><td>${e.days}</td><td>${LV[e.lvl]}</td><td>${sgn(e.R)}</td><td>${f2(e.F)}</td>` + e.f.map((v, k) => `<td>${sgn(v)}</td><td>${v == null || base[H[k]] == null ? '—' : sgn(v - base[H[k]])}</td>`).join('') + '</tr>' });
  document.getElementById('rep-table').innerHTML = html;
  const kp = []; ['买入', '保留卖出', '取消卖出'].forEach(nm => {
    const rr = rows.filter(e => e.nm === nm);
    [20, 60].forEach(h => { const k = H.indexOf(h); const v = rr.map(e => e.f[k]).filter(a => a != null);
      const m = v.length && base[h] !== null ? v.reduce((a, b) => a + b, 0) / v.length - base[h] : null;
      kp.push(`<div class="kpi"><div class="l">${nm} · ${rr.length} 簇 · 后${h}日平均超额</div><div class="v">${sgn(m)}</div><div class="l">胜率 ${v.length ? Math.round(v.filter(a => a > 0).length / v.length * 100) + '%' : '—'}（${v.length} 个有完整后续）</div></div>`) });
  });
  document.getElementById('rep-kpis').innerHTML = kp.join('');
}
/* ---------------- 资金流全景 ---------------- */
const FAMC = {"沪深300": "#c0392b", "上证50": "#e67e22", "中证500": "#f1c40f", "中证1000": "#16a085", "中证2000": "#1abc9c", "中证A500": "#8e44ad", "创业板": "#2980b9", "科创": "#34495e", "其他宽基": "#95a5a6"};
function drawFlow() {
  const ov = R.overview;
  const groups = Object.entries(FAMC);
  const agg = () => {
    const step = Number(document.getElementById('flow-agg').value);
    const endpoints = [];
    for (let i = 0; i < ov.x.length; i += step) endpoints.push(Math.min(i + step - 1, ov.x.length - 1));
    const dates = endpoints.map(i => ov.x[i]);
    const measures = groups.map(([name, color]) => ({ name, color,
      values: endpoints.map((end, i) => {
        const part = ov.flows[name].slice(i * step, end + 1);
        return part.every(Number.isFinite) ? part.reduce((total, value) => total + value, 0) : null;
      })
    }));
    const gaps = endpoints.map((end, i) => ov.total.slice(i * step, end + 1).every(Number.isFinite) ? null : 0);
    drawFlowChart('flow-chart', dates, measures, endpoints.map(i => ov.sse[i]), { gaps });
  };
  document.getElementById('flow-agg').onchange = agg;
  agg();
  const last = ov.total.findLastIndex(Number.isFinite);
  let first = last;
  while (first > 0 && Number.isFinite(ov.total[first - 1])) first--;
  const dates = ov.x.slice(first, last + 1);
  const totals = [['全部宽基', '#1f2d3d', ov.total], ...groups.map(([name, color]) => [name, color, ov.flows[name]])];
  const measures = totals.map(([name, color, values]) => {
    let sum = 0;
    return { name, color, values: values.slice(first, last + 1).map(value => {
      if (!Number.isFinite(value)) return null;
      return sum += value;
    }) };
  });
  drawFlowChart('cum-chart', dates, measures, ov.sse.slice(first, last + 1), { cumulative: true });
  document.getElementById('cumulative-window').textContent = '最近连续完整区间 ' + dates[0] + ' 至 ' + dates.at(-1);
  const tb = (rows, title) => '<tr><th>' + title + '</th><th>净申购（亿元）</th><th>当日上证</th><th>后5日</th><th>后20日</th><th>后60日</th><th>主要来源</th></tr>' + rows.map(e => {
    const fam = Object.entries(e.fam).filter(([, value]) => Number.isFinite(value)).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 2).map(([k, v]) => `${k} ${v.toFixed(0)}`).join('，');
    return `<tr><td>${e.date}</td><td>${f2(e.flow, 1)}</td><td>${sgn(e.ret1)}</td><td>${sgn(e.f5)}</td><td>${sgn(e.f20)}</td><td>${sgn(e.f60)}</td><td style="text-align:left">${fam}</td></tr>` }).join('');
  document.getElementById('top-in').innerHTML = tb(ov.topIn, '净申购最大');
  document.getElementById('top-out').innerHTML = tb(ov.topOut, '净赎回最大');
  document.getElementById('meta-table').innerHTML = '<tr><th>代码</th><th>名称</th><th>家族</th><th>跟踪指数</th><th>成立</th><th>估算规模（亿元）</th><th>规模日期</th></tr>' +
    ov.meta.sort((a, b) => b.aum_last - a.aum_last).map(m => `<tr><td>${escape(m.code)}</td><td style="text-align:left">${escape(m.name)}</td><td>${escape(m.family)}</td><td style="text-align:left">${escape(m.track)}</td><td>${escape(m.inception)}</td><td>${f2(m.aum_last, 1)}</td><td>${escape(m.aum_date ?? '—')}</td></tr>`).join('');
}

/* ---------------- 信号检验 ---------------- */
const SIDE = {buy: '买入', sell_keep: '保留卖出', sell_cancel: '取消卖出'};
function evRow(label, e, side) {
  return `<tr><td>${label}</td><td>${e.n}</td>` + ['5', '10', '20', '60'].map(h => { const d = e[h]; if (!d || !d.n) return '<td>—</td><td>—</td><td>—</td>';
    const p = side === 'buy' ? d.p_boot : d.p_low; return `<td>${sgn(d.excess)}</td><td>${d.win == null ? '—' : Math.round(d.win * 100) + '%'}</td><td>${p == null ? '—' : (p < 0.05 ? '<b>' + f2(p) + '</b>' : f2(p))}</td>` }).join('') + '</tr>';
}
const evHead = first => `<tr><th>${first}</th><th>簇数</th>` + ['5', '10', '20', '60'].map(h => `<th>${h}日超额</th><th>胜率</th><th>p</th>`).join('') + '</tr>';
function drawTest() {
  Object.assign(R, analyzeMarket(E));
  let h = evHead('口径 / 信号');
  ['full', 'expanding'].forEach(m => ['buy', 'sell_keep', 'sell_cancel'].forEach(s => h += evRow(`${m === 'full' ? '全样本' : '扩展窗口'} · ${SIDE[s]}`, R.replicate[m][s], s)));
  document.getElementById('t-rep').innerHTML = h + `<tr><td colspan="14" class="note" style="text-align:left">信号日期（扩展窗口·买入）：${R.replicate.expanding.buy.dates.join('，')}；（全样本·买入）：${R.replicate.full.buy.dates.join('，')}</td></tr>`;
  const drawCtl = () => {
    const m = document.getElementById('ctl-mode').value, hh = document.getElementById('ctl-h').value;
    const cals = [['dev', '背离'], ['flow', '纯资金'], ['price', '纯价格']];
    ['buy', 'sell_keep'].forEach(s => {
      const ys = cals.map(([c]) => R.control[`${c}|${m}`][s][hh]?.excess), ns = cals.map(([c]) => R.control[`${c}|${m}`][s].n);
      drawEventBars(s === 'buy' ? 'ctl-buy' : 'ctl-sell', cals.map((c, i) => c[1] + ' · ' + ns[i] + ' 簇'),
        [{ name: SIDE[s], values: ys.map(value => value == null ? null : value * 100), color: '#376ebd' }],
        SIDE[s] + '信号 · 后' + hh + '日平均超额');

    });
    let t = evHead('口径 · 信号');
    cals.forEach(([c, n]) => ['buy', 'sell_keep'].forEach(s => t += evRow(`${n} · ${SIDE[s]}`, R.control[`${c}|${m}`][s], s)));
    document.getElementById('t-ctl').innerHTML = t;
  };
  document.getElementById('ctl-mode').onchange = drawCtl; document.getElementById('ctl-h').onchange = drawCtl; drawCtl();
  const drawSplit = () => {
    const rows = R.price_split[document.getElementById('split-mode').value];
    const g = [['有资金确认', rows.filter(e => e.confirmed === true)], ['无资金确认', rows.filter(e => e.confirmed === false)]];
    const groups = g.map(([name, rows], index) => ({
      name: name + '（' + rows.length + ' 次）', color: index ? '#a5b5c6' : '#376ebd',
      values: ['f5', 'f20', 'f60'].map(field => {
        const values = rows.map(row => row[field]).filter(Number.isFinite);
        return values.length ? values.reduce((total, value) => total + value, 0) / values.length * 100 : null;
      })
    }));
    drawEventBars('split-chart', ['后5日', '后20日', '后60日'], groups, '事件后平均收益');
    document.getElementById('t-split').innerHTML = '<tr><th>暴跌簇首日</th><th>资金确认</th><th>5日涨跌</th><th>5日申购%</th><th>后5日</th><th>后20日</th><th>后60日</th></tr>' +
      rows.map(e => `<tr><td>${e.date}</td><td>${e.confirmed === null ? '资料不足' : e.confirmed ? '有' : '无'}</td><td>${sgn(e.R5)}</td><td>${f2(e.F5)}</td><td>${sgn(e.f5)}</td><td>${sgn(e.f20)}</td><td>${sgn(e.f60)}</td></tr>`).join('');
  };
  document.getElementById('split-mode').onchange = drawSplit; drawSplit();
  const ps = document.getElementById('path-sel'); Object.keys(R.paths).forEach(k => { if (R.paths[k]) { const o = document.createElement('option'); o.textContent = k; ps.appendChild(o) } });
  const drawPath = () => drawEventPath(R.paths[ps.value]);
  if (ps.options.length) { ps.onchange = drawPath; drawPath(); }
  else {
    document.getElementById('path-controls').hidden = true;
    document.getElementById('path-chart').hidden = true;
    document.getElementById('path-empty').hidden = false;
  }

}

const DRAW = {'s-rep': () => { buildCtrl(); drawRep() }, 's-flow': drawFlow, 's-test': drawTest};
let savedTab;
try { savedTab = localStorage.getItem('ftshare:etf-divergence-tab'); } catch {}
const defaultTab = Object.hasOwn(DRAW, savedTab) ? savedTab : 's-rep';
function showFromLocation() {
  const id = window.location.hash.slice(1);
  if (Object.hasOwn(DRAW, id)) {
    show(id);
    document.getElementById(id).scrollIntoView();
  } else {
    show(defaultTab);
  }
}
window.addEventListener('hashchange', showFromLocation);
showFromLocation();
}

await start().catch(error => {
  const state = document.getElementById('market-state');
  state.textContent = '行情暂不可用 ';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = '重新加载';
  retry.onclick = () => location.reload();
  state.append(retry);
  document.getElementById('market-status').textContent = 'FtShare 行情加载失败';
});
