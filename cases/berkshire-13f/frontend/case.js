import { events as publicEvents } from './events.js';

let events = [];

const byId = id => document.getElementById(id);
const el = (tag, content, cls) => {
  const node = document.createElement(tag);
  if (content != null) node.textContent = content;
  if (cls) node.className = cls;
  return node;
};
const label = (id, content) => { byId(id).textContent = content; };
const pct = (v, signed = false) => v == null ? '—' : (v < 0 ? '−' : signed && v > 0 ? '+' : '') + Math.abs(v).toFixed(1) + '%';
const format = n => n == null ? '—' : n.toLocaleString('zh-CN', {maximumFractionDigits: 2});
const buy = action => /增持|新建|新进|建仓/.test(action);
const tone = action => buy(action) ? 'increase' : /减持|清仓|退出/.test(action) ? 'decrease' : '';
const cached = new Map();
async function view(path) {
  if (cached.has(path)) return cached.get(path);
  const pending = (window.ftInitialFetch ?? fetch)('/api/berkshire-13f/' + path).then(async res => {
    if (!res.ok) throw new Error(res.status === 429 ? '查看较频繁，请稍后再试。' : '本期数据暂不可用，请稍后重试。');
    return res.json();
  });
  cached.set(path, pending);
  try { return await pending; } catch (e) { cached.delete(path); throw e; }
}
function button(text, fn, cls) {
  const b = el('button', text, cls);
  b.type = 'button';
  b.onclick = fn;
  return b;
}
function option(key, text = key) {
  const o = el('option', text);
  o.value = key;
  return o;
}
let calendar, index, summary, requestId = 0, playing = false, speed = 1, timer, hoverTimer, hoverKey;
const detailState = {
  positions: {rows: byId('holdings').tBodies[0]},
  moves: {rows: byId('moves')}
};
for (const [kind, state] of Object.entries(detailState)) {
  state.scroll = byId(kind + '-scroll');
  state.status = byId(kind + '-status');
}
const chart = byId('hm-return-chart'), matrix = byId('hm-matrix');
const selected = () => calendar.quarters[index];
const dateQuarter = day => day.slice(0,4) + 'Q' + Math.ceil(Number(day.slice(5,7))/3);
const reportOpen = () => !byId('report-positions').hidden;
const inside = (n, max) => Math.max(0, Math.min(n, max));
function setStatus(message) {
  const s = byId('case-status');
  s.hidden = !message;
  s.textContent = message || '';
  if (message) s.append(' ', button('重试', () => calendar ? selectQuarter(index) : location.reload()));
}
function stop() {
  automatic = false;
  playing = false;
  clearTimeout(timer);
  label('hm-play','▶ 播放');
  byId('hm-play').setAttribute('aria-pressed','false');
  document.querySelectorAll('.hm-image-row.reveal').forEach(n => n.classList.remove('reveal'));
  if (calendar) chart.src = calendar.curve;
}
function hoverOff() {
  clearTimeout(hoverTimer);
  hoverKey = null;
  byId('hm-hover').hidden = true;
}
function tooltip(text, x, y) {
  const box = byId('hm-hover');
  box.textContent = text; box.hidden = false;
  box.style.left = inside(x + 10, innerWidth - box.offsetWidth - 6) + 'px';
  box.style.top = inside(y + 10, innerHeight - box.offsetHeight - 6) + 'px';
}
function quarterAt(e, target) {
  const r = target.getBoundingClientRect();
  return inside(Math.floor((e.clientX-r.left) / r.width * calendar.quarters.length),calendar.quarters.length-1);
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const autoplayKey = 'ftshare.berkshire.holdings.lastAutoplayDay';
const openedWithLink = Boolean(location.hash);
let automatic = false, interacted = false, hintStep = 0, hintTimer;
let hintNode, hintTip = false;
function clearHint() {
  hintNode?.remove();
  hintNode = null;
  if (hintTip) hoverOff();
  hintTip = false;
}
function showHint() {
  clearHint();
  if (!summary || interacted || playing || document.hidden || reducedMotion.matches) return;
  const viewport = document.querySelector('.hm-scroll').getBoundingClientRect();
  const headerBottom = document.querySelector('.ft-nav')?.getBoundingClientRect().bottom ?? 0;
  const rows = [...byId('hm-rows').children].filter(row => {
    const box = row.getBoundingClientRect();
    return box.top >= Math.max(viewport.top, headerBottom) && box.bottom <= Math.min(innerHeight, viewport.bottom);
  });
  if (!rows.length) return;
  const row = rows[hintStep++ % rows.length], raster = row.querySelector('.hm-image-row');
  const box = raster.getBoundingClientRect(), left = Math.max(box.left, viewport.left, row.querySelector('.hm-name').getBoundingClientRect().right);
  const right = Math.min(box.right, viewport.right, row.querySelector('.hm-weight').getBoundingClientRect().left);
  if (right - left < 15) return;
  const selectedX = box.left + (index + 0.5) * box.width / calendar.quarters.length;
  const x = selectedX >= left && selectedX <= right ? selectedX : (left + right) / 2;
  const i = quarterAt({clientX:x}, raster);
  const hint = el('span', null, 'hm-tap-hint');
  hint.setAttribute('aria-hidden','true');
  hint.style.left = (x - box.left) + 'px';
  hint.innerHTML = '<svg viewBox="0 0 32 36" fill="none"><path d="M9 22V5a2 2 0 0 1 4 0v11-4a2 2 0 0 1 4 0v4-2a2 2 0 0 1 4 0v3-1a2 2 0 0 1 4 0v7c0 4-2 7-4 10H12c-2-4-6-8-9-13-1-2 1-4 3-2l3 4Z" fill="var(--surface)" stroke="var(--ink-1)" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  hintNode = hint;
  raster.append(hint);
  hint.addEventListener('animationstart', e => {
    if (e.animationName !== 'hm-tap-ring' || hintNode !== hint) return;
    tooltip(calendar.quarters[i] + ' · ' + row.querySelector('.hm-name b').textContent + '\n' +
      (i === index ? '持仓比例 ' + row.querySelector('.hm-weight').textContent : '点选查看该季度'), x, box.top + box.height / 2);
    hintTip = true;
  });
  hint.addEventListener('animationend', e => { if (e.animationName === 'hm-hint-fade' && hintNode === hint) clearHint(); });
}
function startPlayback(auto) {
  if (!calendar || document.hidden) return;
  clearHint();
  automatic = auto;
  if (auto) { speed = 8; label('hm-speed','倍速 8×'); }
  playing = true;
  label('hm-play','Ⅱ 暂停'); byId('hm-play').setAttribute('aria-pressed','true');
  selectQuarter(index >= calendar.quarters.length - 1 ? 0 : index);
}
function maybePlay() {
  if (!summary || openedWithLink || interacted || reducedMotion.matches || document.hidden || playing) return;
  const claim = () => {
    if (document.hidden || interacted || playing || reducedMotion.matches) return;
    try {
      const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'}).format(new Date());
      if (localStorage.getItem(autoplayKey) === today) return;
      localStorage.setItem(autoplayKey,today);
    } catch { return; }
    history.replaceState(null,'',location.pathname + location.search);
    startPlayback(true);
  };
  if (navigator.locks) navigator.locks.request(autoplayKey,claim).catch(()=>{});
  else claim();
}
function onInteraction(e) {
  interacted = true;
  clearInterval(hintTimer);
  clearHint();
  if (automatic && !e.target.closest?.('.hm-controls')) { stop(); loadVisible(); }
}
for (const type of ['pointerdown','keydown','wheel']) document.addEventListener(type,onInteraction,{capture:true,passive:true});
document.addEventListener('scroll', clearHint, {capture:true,passive:true});
byId('hm-rows').addEventListener('pointermove', clearHint);
document.addEventListener('visibilitychange',()=>{ if (document.hidden) clearHint(); else maybePlay(); });
reducedMotion.addEventListener('change',()=>{ if (reducedMotion.matches) {clearHint();if(automatic){stop();loadVisible();}} });

function go(i) { stop(); return selectQuarter(i); }
function mountEventTimeline(quarters, records) {
  const rail = byId('hm-marks'), panel = byId('hm-event-popup'), slider = byId('hm-slider');
  const dates = new Map(quarters.map((q, i) => [q, i]));
  const grouped = new Map(), markers = new Map(), pins = [];

  let shown = -1, selectedMark = null, dismissed = false;
  let pending = -1, dwell, leave, touching = null;

  for (const record of records) {
    const column = dates.get(dateQuarter(record[0]));
    if (column === undefined) continue;
    if (!grouped.has(column)) grouped.set(column, []);
    grouped.get(column).push(record);
  }
  const clearPending = () => { clearTimeout(dwell); pending = -1; };
  function hide() {
    clearTimeout(leave);
    shown = -1;
    panel.hidden = true;
    rail.classList.remove('event-open');
  }
  function position() {
    if (panel.hidden) return;
    const dot = markers.get(shown).getBoundingClientRect();
    const card = byId('holdings-map').getBoundingClientRect();
    const cx = dot.left + dot.width / 2;
    if (cx < 0 || cx > innerWidth || dot.bottom < 0 || dot.top > innerHeight) { hide(); return; }
    const minX = Math.max(6, card.left + 6), maxX = Math.min(innerWidth - 6, card.right - 6);
    const left = Math.max(minX, Math.min(cx - panel.offsetWidth / 2, maxX - panel.offsetWidth));
    const above = dot.top - panel.offsetHeight - 8;
    panel.classList.toggle('below', above < 6);
    panel.style.left = left + 'px';
    panel.style.top = (above < 6 ? dot.bottom + 8 : above) + 'px';
    panel.style.setProperty('--tip', Math.max(8, Math.min(cx-left, panel.offsetWidth-8)) + 'px');
  }
  function show(i) {
    clearTimeout(leave);
    const items = grouped.get(i);
    if (!items) { hide(); return; }
    if (shown === i && !panel.hidden) return;
    shown = i;
    label('hm-event-quarter', quarters[i] + ' · ' + items.length + ' 件大事');
    byId('hm-event-stories').replaceChildren(...items.map(([day, title, description, source, url]) => {
      const story = el('div', null, 'event-story'), line = el('div', null, 'event-source'), time = el('time', day);
      time.dateTime = day; line.append(time);
      if (/^https:\/\//i.test(url)) {
        const link = el('a', source + ' ↗');
        link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; line.append(link);
      }
      story.append(el('strong', title), el('p', description), line); return story;
    }));
    panel.hidden = false; rail.classList.add('event-open'); position();
  }
  function inspect(i, commit) {
    dismissed = false;
    show(i);
    if (commit) {
      clearPending();
      if (i !== index || playing) go(i);
    } else if (i !== pending && !playing) {
      clearPending();
      if (i !== index) {
        pending = i;
        dwell = setTimeout(() => { pending = -1; go(i); }, 260);
      }
    }
  }
  function scheduleHide() {
    clearPending();
    clearTimeout(leave);
    leave = setTimeout(() => { if (!panel.matches(':hover,:focus-within')) hide(); }, 320);
  }
  for (const [i, items] of [...grouped].sort((a,b) => a[0]-b[0])) {
    const featured = items.find(record => record[5]);
    const short = featured ? featured[5] : items[0][1];
    const dot = el('i', null, 'event-dot');
    dot.style.left = (i + .5) / quarters.length * 100 + '%'; dot.setAttribute('aria-hidden','true');
    markers.set(i,dot); rail.append(dot);
    const hit = button(short, () => inspect(i,true), 'event-pin');
    hit.dataset.column = i;
    hit.setAttribute('aria-label', quarters[i] + '，' + items.map(r=>r[1]).join('、'));
    hit.setAttribute('aria-controls',panel.id);
    hit.onfocus = () => { dismissed = false; show(i); };
    rail.append(hit);
    const stem = el('i', null, 'event-stem');
    stem.style.left = dot.style.left;
    stem.setAttribute('aria-hidden','true');
    rail.append(stem);
    pins.push({hit, dot, stem, featured: Boolean(featured)});

  }
  rail.parentElement.hidden = !grouped.size;
  function layout() {
    const width = rail.clientWidth; if (!width) return;
    const lanes = [[], []];
    let preferred = 0;
    for (const pin of pins) pin.hit.className = 'event-pin';
    const candidates = pins.map(pin => ({...pin, width: pin.hit.offsetWidth}));
    candidates.sort((a,b) => Number(b.featured) - Number(a.featured));
    for (const {hit, dot, stem, width: labelWidth} of candidates) {
      const center = parseFloat(dot.style.left) * width / 100;
      let left = 0;
      const lane = [preferred, 1 - preferred].find(row => {
        let start = 0;
        for (const box of [...lanes[row], {left: width + 6}]) {
          // Keep the stem inside its label even when a nearby label shifts it sideways.
          const min = Math.max(start, center - labelWidth + 2);
          const max = Math.min(box.left - 6 - labelWidth, center - 2);
          if (min <= max) {
            left = Math.max(min, Math.min(center - labelWidth / 2, max));
            return true;
          }
          start = box.right + 6;
        }
        return false;
      });
      const visible = lane !== undefined && labelWidth <= width;
      hit.className = visible ? 'event-pin' : 'event-hit';
      hit.style.left = visible ? left + 'px' : dot.style.left;
      hit.classList.toggle('below-axis', visible && lane === 1);
      dot.classList.toggle('pinned', visible);
      stem.classList.toggle('below-axis', visible && lane === 1);
      stem.hidden = !visible;
      if (visible) {
        lanes[lane].push({left, right:left + labelWidth});
        lanes[lane].sort((a,b) => a.left - b.left);
        preferred = 1 - lane;
      }
    }
    let edge = -32;
    for (const year of byId('hm-axis').children) {
      const start = (parseInt(year.style.gridColumnStart,10)-1) / quarters.length * width;
      year.style.visibility = start >= edge+4 && start+26 <= width ? 'visible' : 'hidden';
      if (year.style.visibility === 'visible') edge = start+26;
    }
    position();
  }
  const observer = new ResizeObserver(layout);
  observer.observe(rail);
  window.addEventListener('resize',layout);
  document.addEventListener('scroll',position,{capture:true,passive:true});
  const rows = byId('hm-rows');
  for (const area of [rail,rows]) {
    function column(e) {
      const hit = e.target.closest('[data-column]');
      if (hit && area === rail) return Number(hit.dataset.column);
      const cell = area === rail ? rail : rows.querySelector('.hm-image-row');
      if (!cell) return -1;
      const r = cell.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX >= r.right) return -1;
      return quarterAt(e,cell);
    }
    area.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' && touching !== e.pointerId) return;
      const i = column(e);
      if (i < 0) {scheduleHide(); return;}
      if (grouped.has(i)) hoverOff();
      inspect(i,false);
    });
    area.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' || column(e) < 0) return;
      touching = e.pointerId;
      if (!e.target.closest('button')) area.setPointerCapture(e.pointerId);
      show(column(e)); dismissed = false;
    });
    area.addEventListener('pointerup', e => {
      if (touching !== e.pointerId) return;
      touching = null;
      const i = column(e);
      if (i >= 0) inspect(i,true);
    });
    area.addEventListener('pointercancel', () => {touching=null;clearPending();hide();});
    area.addEventListener('pointerleave', e => {if (e.pointerType !== 'touch' && !panel.contains(e.relatedTarget)) scheduleHide();});
  }
  panel.addEventListener('pointerenter', () => clearTimeout(leave));
  panel.addEventListener('pointerleave', scheduleHide);
  function close() {
    if (panel.contains(document.activeElement)) slider.focus({preventScroll:true});
    dismissed = true; clearPending(); hide();
  }
  byId('hm-event-close').onclick = close;
  document.addEventListener('keydown', e => {if (e.key === 'Escape' && !panel.hidden) close();});
  document.addEventListener('pointerdown', e => {
    if (!rail.contains(e.target) && !rows.contains(e.target) && !panel.contains(e.target)) {
      clearPending(); hide(); dismissed = false;
    }
  });
  return {
    preview(i) { dismissed=false; clearPending(); show(i); },
    selected(i) {
      clearPending();
      selectedMark?.classList.remove('active');
      selectedMark = markers.get(i); selectedMark?.classList.add('active');
      if (!dismissed) show(i);
    },
    has(i) {return grouped.has(i);}
  };
}

let eventTimeline;
function createTimeline() {
  const qs = calendar.quarters;
  matrix.style.setProperty('--quarters',qs.length);
  byId('hm-slider').max = qs.length - 1;
  byId('quarter-select').replaceChildren(...[...qs].reverse().map(q => option(q)));
  byId('history-year').append(...[...new Set(qs.map(q=>q.slice(0,4)))].reverse().map(y=>option(y)));
  eventTimeline = mountEventTimeline(qs, events);
  qs.forEach((q,i)=>{
    if (!q.endsWith('Q1')) return;
    const y = el('span', q.slice(0,4));
    y.style.gridColumn = (i+1) + ' / span ' + Math.min(4,qs.length-i);
    byId('hm-axis').append(y);
  });
  calendar.axis.forEach((v,i)=>{
    const n=el('small',format(v)+'%'); n.style.top=[3,50,97][i]+'%'; byId('hm-return-axis').append(n);
  });
  const colors=['#edf0ed','#dcece0','#b7d8be','#86b897','#549474','#326d53','#174936'];
  ['未持有','<2%','2–5%','5–10%','10–20%','20–40%','≥40%'].forEach((t,i)=>{
    const item=el('span'),swatch=el('i');
    swatch.style.background=colors[i]; item.append(swatch,t); byId('hm-legend').append(item);
  });
  chart.onpointermove = e => {
    const i=quarterAt(e,chart), key=qs[i];
    if (hoverKey===key) return;
    hoverOff(); hoverKey=key;
    const x=e.clientX,y=e.clientY;
    if(playing && i>index){tooltip(key+' · 点选查看该季',x,y);return;}
    hoverTimer=setTimeout(async()=>{
      try { const point=await view('point/'+key); if(hoverKey===key) tooltip(point.date+'\n组合 '+pct(point.cumulative[0],true)+' · 伯克希尔 '+pct(point.cumulative[1],true),x,y); }
      catch { if(hoverKey===key) tooltip(key+' · 点选查看该季',x,y); }
    },220);
  };
  chart.onpointerleave=hoverOff; chart.onclick=e=>go(quarterAt(e,chart));
  label('subtitle',qs[0]+' – '+qs.at(-1));
}
function renderMap(s) {
  const qs=calendar.quarters;
  matrix.style.setProperty('--active-quarter',index);
  byId('hm-rows').replaceChildren(...s.leaders.map(([name,ticker,w],rank)=>{
    const row=el('div',null,'hm-row'), title=el('span',null,'hm-name'), raster=el('span',null,'hm-image-row'+(playing?' reveal':''));
    title.append(el('small',rank+1),el('b',name)); title.title=[name,ticker].filter(Boolean).join(' · ');
    raster.style.backgroundImage='url("'+s.heat+'")'; raster.style.backgroundPosition='0 '+(rank*100/14)+'%';
    raster.onpointermove=e=>{const i=quarterAt(e,raster);if(eventTimeline.has(i))return;tooltip(qs[i]+' · '+name+'\n'+(i===index?'持仓比例 '+pct(w):'点选查看该季度'),e.clientX,e.clientY);};
    raster.onpointerleave=hoverOff; raster.onclick=async e=>{
      const i=quarterAt(e,raster);
      await go(i);
      if (summary?.label!==qs[i] || playing) return;
      const match=summary.leaders.find(([company,symbol])=>ticker ? symbol===ticker : company===name);
      tooltip(qs[i]+' · '+name+'\n'+(match?'持仓比例 '+pct(match[2]):'查看本季持仓明细'),e.clientX,e.clientY);
    };
    row.append(title,raster,el('span',pct(w),'hm-weight')); return row;
  }));

  chart.src=playing?s.curveToDate:calendar.curve;
  label('hm-return-portfolio',pct(s.cumulative[0],true)); label('hm-return-brkb',pct(s.cumulative[1],true));
  label('hm-total',pct(s.top15)); label('hm-summary-quarter',s.label);
  byId('hm-trend').src=s.concentration;
  label('hm-lead','第一大持仓 · '+s.leaders[0][0]+' '+pct(s.leaders[0][2]));
  label('hm-story','前五大合计 '+pct(s.top5)+'，前十五大合计 '+pct(s.top15)+'。');
  byId('hm-events').replaceChildren(...events.filter(([d])=>dateQuarter(d)===s.label).map(([d,t,desc,source,url])=>{
    const div=el('div'),link=el('a',source+' ↗'); link.href=url;link.target='_blank';link.rel='noopener noreferrer';
    div.append(el('b',d+' · '+t),el('span',desc),link);return div;
  }));
}
function renderReport(s) {
  label('position-title',s.label+' 持仓'); label('rank-caption','申报日 '+s.filed);
  byId('quarter-head').replaceChildren(...[['申报市值',format(s.total)+' 亿美元'],['申报持仓',s.positions+' 项'],['组合季度收益',pct(s.returns[0],true)],['伯克希尔季度收益',pct(s.returns[1],true)]].map(([k,v])=>{const d=el('div');d.append(el('small',k),el('strong',v));return d;}));
  label('holdings-sub',s.label+' · 按季末申报市值排序');label('holdings-foot','持股数与市值按展示精度取整。');
  label('move-quarter',s.label);label('move-detail-period',s.label+' · 与上季披露记录比较');
  label('move-caption',s.movesCount?'按估算变动金额排序 · 亿美元':'本季无已核验的变动记录');
  const max=s.largestMoves[0]?.[2]||1;
  byId('move-bars').replaceChildren(...s.largestMoves.map(([name,a,v])=>{
    const row=el('div',null,'move-plot-row'),track=el('span',null,'move-track'),bar=el('i',null,buy(a)?'buy':'sell');
    bar.style.width=Math.max(1,v/max*49)+'%';track.append(bar);row.append(el('span',name,'move-name'),el('span',a,tone(a)),track,el('b',format(v)));return row;
  }));
  label('thinking',s.movesCount?'本季有 '+s.movesCount+' 条已核验变动记录。金额按季末持股数变化估算。':'本季暂无已核验的变动明细。');
  label('overview-sub','按季度回看持仓结构、集中度与股价表现。');
  const first=s.leaders[0];
  byId('overview').replaceChildren(el('h3',s.label+' 持仓回顾'),el('p','该季伯克希尔申报 '+s.positions+' 项持仓，总市值约 '+format(s.total)+' 亿美元。'+first[0]+' 位居首位，占 '+pct(first[2])+'。'),
    el('p','前五大持仓合计占 '+pct(s.top5)+'，前十五大占 '+pct(s.top15)+'。'),
    el('p',s.returns[0]==null?'本季为收益比较的起点。':'本季度申报组合估算收益为 '+pct(s.returns[0],true)+'，同期伯克希尔股价涨跌幅为 '+pct(s.returns[1],true)+'。'));
  renderHistory();
}
function renderHistory(){
  const year=byId('history-year').value;
  byId('history-quarters').replaceChildren(...calendar.quarters.map((q,i)=>({q,i})).filter(({q})=>q.startsWith(year)).reverse().map(({q,i})=>{
    const b=button(q,()=>go(i));b.setAttribute('aria-pressed',String(i===index));return b;
  }));
}
function clearDetail(kind) {
  const state = detailState[kind];
  state.nextPage = 1;
  state.loading = false;
  state.failed = false;
  state.scroll.scrollTop = 0;
  state.scroll.scrollLeft = 0;
  state.rows.replaceChildren();
  state.status.replaceChildren();
}

function positionRow([name, symbol, shares, value, weight, action, change, returnPct], rank) {
  const row = el('tr');
  row.append(el('td', rank), el('td', [name, symbol].filter(Boolean).join(' · ')),
    el('td', format(shares), 'num'), el('td', format(value), 'num'), el('td', pct(weight), 'num'),
    el('td', [action, pct(change, true)].filter(Boolean).join(' '), 'num ' + tone(action || '')),
    el('td', pct(returnPct, true), 'num'));
  return row;
}

function moveRow([name, action, value]) {
  const entry = el('div', null, 'move-entry');
  const title = el('div', null, 'move-entry-title');
  title.append(el('span', action, tone(action)), el('b', name), el('span', format(value) + ' 亿美元', 'amount'));
  entry.append(title);
  return entry;
}

async function loadDetail(kind, retry = false) {
  const state = detailState[kind];
  if (!summary || playing || !state.visible || state.loading || state.failed || !state.nextPage) return;
  const {scroll, rows, status, nextPage} = state;
  if (!scroll.clientHeight || (kind === 'positions' && !reportOpen())) return;
  const overflow = scroll.scrollHeight - scroll.clientHeight;
  if (!retry && nextPage > 1 && overflow > 1 && (scroll.scrollTop <= 0 || overflow - scroll.scrollTop > 48)) return;

  const token = requestId;
  state.loading = true;
  status.textContent = '正在加载明细…';
  try {
    const data = await view(kind + '/' + summary.label + '/' + nextPage);
    if (token !== requestId) return;
    const firstRank = rows.childElementCount + 1;
    rows.append(...data.rows.map((row, i) => kind === 'positions' ? positionRow(row, firstRank + i) : moveRow(row)));
    state.nextPage = data.rows.length && nextPage < data.pages ? nextPage + 1 : null;
    status.textContent = state.nextPage ? '向下滚动，查看更多' : '';
    if (!rows.childElementCount && kind === 'positions') status.textContent = '本季暂无持仓明细。';
  } catch (error) {
    if (token !== requestId) return;
    state.failed = true;
    status.replaceChildren(error.message, ' ', button('重试', () => {
      state.failed = false;
      scroll.focus({preventScroll: true});
      void loadDetail(kind, true);
    }));
  } finally {
    if (token === requestId) state.loading = false;
  }
  // Fill a resized or initially short viewport before waiting for the next scroll.
  if (token === requestId && !state.failed && state.nextPage && scroll.scrollHeight <= scroll.clientHeight + 1) {
    void loadDetail(kind);
  }
}
function loadVisible() {
  for (const kind of Object.keys(detailState)) void loadDetail(kind);
}
async function selectQuarter(i) {
  const token=++requestId;
  index=inside(i,calendar.quarters.length-1);
  const q=selected();summary=null;hoverOff();
  eventTimeline?.selected(index);
  for(const kind of Object.keys(detailState))clearDetail(kind);
  label('hm-quarter',q);byId('hm-slider').value=index;byId('quarter-select').value=q;
  for(const n of ['hm-prev','prev-quarter'])byId(n).disabled=index===0;
  for(const n of ['hm-next','next-quarter'])byId(n).disabled=index===calendar.quarters.length-1;
  try{
    const s=await view('quarter/'+q);
    if(token!==requestId)return;
    summary=s;setStatus('');document.querySelector('.holdings-columns').hidden=false;
    renderMap(s);renderReport(s);loadVisible();
    if(!playing) history.replaceState(null,'','#'+q);
    if(playing) {
      if(index>=calendar.quarters.length-1){stop();loadVisible();}else{timer=setTimeout(()=>selectQuarter(index+1),Math.max(750/speed, cached.has('quarter/'+calendar.quarters[index+1]) ? 0 : 850));}
    }
  } catch(e) {
    if(token!==requestId)return;
    stop();document.querySelector('.holdings-columns').hidden=true;setStatus(e.message);
  }
}
function setTab(historyTab){
  byId('overview-card').hidden=!historyTab;byId('report-positions').hidden=historyTab;
  for(const [id,on] of [['tab-history',historyTab],['tab-positions',!historyTab]]){
    byId(id).setAttribute('aria-selected',String(on));byId(id).tabIndex=on?0:-1;
  }
  loadVisible();
}
for(const [id,h] of [['tab-history',true],['tab-positions',false]]){
  byId(id).onclick=()=>setTab(h);
  byId(id).onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();setTab(!h);byId(h?'tab-positions':'tab-history').focus();}};
}
document.querySelector('a[href="#tab-history"]').addEventListener('click',()=>setTab(true));
byId('history-year').onchange=renderHistory;
byId('hm-play').onclick=()=>{
  if(playing){stop();loadVisible();return;}
  startPlayback(false);
};
byId('hm-speed').onclick=()=>{speed=({1:2,2:4,4:8,8:0.5,0.5:1})[speed];label('hm-speed','倍速 '+speed+'×');};
for(const id of ['hm-prev','prev-quarter'])byId(id).onclick=()=>go(index-1);
for(const id of ['hm-next','next-quarter'])byId(id).onclick=()=>go(index+1);
byId('quarter-select').onchange=e=>go(calendar.quarters.indexOf(e.target.value));
let slideTimer;
byId('hm-slider').oninput=e=>{clearTimeout(slideTimer);const i=Number(e.target.value);eventTimeline?.preview(i);slideTimer=setTimeout(()=>go(i),100);};
byId('hm-slider').onchange=e=>{clearTimeout(slideTimer);go(Number(e.target.value));};
window.addEventListener('hashchange',()=>{const i=calendar?.quarters.indexOf(location.hash.slice(1));if(i>=0&&i!==index)go(i);});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){stop();loadVisible();}});
async function start(){
  try {
    calendar=await view('calendar');
    events=calendar.events?.length ? calendar.events : publicEvents;
    byId('hm-marks').parentElement.hidden=!events.length;
    createTimeline();
    for (const [kind, state] of Object.entries(detailState)) {
      const observer = new IntersectionObserver(([entry]) => {
        state.visible = entry.isIntersecting;
        if (state.visible) void loadDetail(kind);
      });
      observer.observe(state.scroll);
      state.scroll.addEventListener('scroll', () => loadDetail(kind), {passive: true});
      new ResizeObserver(() => loadDetail(kind)).observe(state.scroll);
    }
    const ro=new ResizeObserver(([entry])=>{document.querySelector('.holdings-columns').style.setProperty('--left-intro-height',entry.contentRect.height+'px');});
    ro.observe(document.querySelector('.holdings-intro'));
    const target=calendar.quarters.indexOf(location.hash.slice(1));
    await selectQuarter(target<0?calendar.quarters.length-1:target);
    maybePlay();
    if (!interacted) hintTimer = setInterval(showHint,5000);
  }catch(e){setStatus(e.message);}
}
start();
