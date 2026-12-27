const chartRoots = {
  'etf-flow': '#radar canvas, #chart canvas, #chart svg, #chartBroad canvas, #chartBroad svg',
  'vix-watch': '#trends canvas, #trends svg',
  'basis-monitor': '#basis-chart[aria-busy="false"] canvas',
  'berkshire-13f': '#hm-return-chart[src]',
  'sector-flow': '#poster path[d]:not(defs *)',
  'kol-opinion-map': '.kol-main iframe',
  'etf-divergence': '#rep-chart canvas, #flow-chart canvas',
  chips: '#plot'
};

const caseControls = {
  'etf-flow': '#radarTime, #radarFollow, #broadYears button, #broadAll, #broadRecent',
  'vix-watch': '#date, #prev, #next, #latest',
  'basis-monitor': '#instruments button, #ranges button',
  'berkshire-13f': '#history-year, #hm-prev, #hm-next',
  'sector-flow': '#dayButton, #play, #scrub, #scale, #rankIn, #rankOut',
  'etf-divergence': '#reset-filters, #ctrl select, #ctrl button, #advanced-ctrl select, #flow-agg, #ctl-mode, #ctl-h, #split-mode, #path-sel',
  chips: '#play, #speed, #prev, #next, #window-start, #window-end'
};

const caseEvents = new Set(['visit','chart_visible','filter','ftshare_home','ftshare_key','ftshare_docs','page_error']);

const tags = new Set([
  'ftshare_fincase','ftshare','github','wechat','weixin','feishu','xiaohongshu','zhihu',
  'xueqiu','google','bing','referral','social','email','qr','cpc','organic',
  'ftshare-ecosystem','qa-check','qa','other'
]);
const fields = ['source', 'medium', 'campaign'];

function attribution(search) {
  const query = new URLSearchParams(search);
  const utm = {};
  for (const key of fields) {
    const value = query.get('utm_' + key)?.toLowerCase();
    if (value) utm[key] = tags.has(value) ? value : 'other';
  }
  return utm;
}

export function validCaseBatch(batch) {
  return batch && typeof batch === 'object' && Object.keys(batch).every(k => ['id','caseId','events','utm'].includes(k)) &&
    (!Object.hasOwn(batch, 'utm') || (batch.utm && typeof batch.utm === 'object' && !Array.isArray(batch.utm) &&
      Object.entries(batch.utm).every(([k,v]) => fields.includes(k) && tags.has(v)))) &&
    typeof batch.id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(batch.id) &&
    typeof batch.caseId === 'string' && Object.hasOwn(chartRoots, batch.caseId) && Array.isArray(batch.events) && batch.events.length > 0 &&
    new Set(batch.events).size === batch.events.length && batch.events.every(event => caseEvents.has(event));
}

const ftshareClick = {
  '/': 'ftshare_home',
  '/api-keys': 'ftshare_key'
};

function destination(link) {
  if (!link) return;
  try {
    const url = new URL(link.href);
    if (url.origin !== 'https://ftai.chat') return;
    if (/^\/ftshare-gateway\/doc(?:\/|$)/.test(url.pathname)) return 'ftshare_docs';
    return ftshareClick[url.pathname];
  } catch { /* Ignore non-web links. */ }
}

export function startCaseMetrics(window, document) {
  const caseId = document.body.dataset.ftCase;
  if (!Object.hasOwn(chartRoots, caseId) || !window.crypto?.randomUUID) return;
  if (document.documentElement.dataset.dataMode === 'demo') return;

  const utm = attribution(window.location?.search);
  const recorded = new Set(), pending = new Set();
  let timer;
  function flush() {
    window.clearTimeout(timer);
    timer = undefined;
    if (!pending.size) return;
    const body = JSON.stringify({ id: window.crypto.randomUUID(), caseId, utm, events: [...pending] });
    pending.clear();
    const send = attempt => window.fetch('/api/case-metrics', {
      method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' }, body
    }).then(response => {
      if (response && (response.status === 429 || response.status >= 500)) throw Error('Retry');
    }).catch(() => {
      if (attempt < 2) window.setTimeout(() => send(attempt + 1), 1000 * (attempt + 1));
    });
    send(0);
  }
  function record(event) {
    if (!event || recorded.has(event)) return;
    recorded.add(event);
    pending.add(event);
    timer ??= window.setTimeout(flush, 2000);
  }
  if (document.visibilityState === 'visible') record('visit');
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') record('visit');
    else flush();
  });
  window.addEventListener('pagehide', flush);
  document.addEventListener('click', event => {
    if (!event.defaultPrevented) record(destination(event.target.closest?.('a[href]')));
    if (event.target.closest?.('.ft-dashboard-content button[aria-pressed], .ft-dashboard-content [role="tab"]') ||
        caseControls[caseId] && event.target.closest?.(caseControls[caseId])) record('filter');
  });
  document.addEventListener('change', event => {
    if (event.target.closest?.('.ft-dashboard-content select, .ft-dashboard-content input[type="date"], .ft-dashboard-content input[type="range"]') ||
        caseControls[caseId] && event.target.closest?.(caseControls[caseId])) record('filter');
  });
  window.addEventListener('error', event => {
    if (event.target === window) record('page_error');
  });
  window.addEventListener('unhandledrejection', () => record('page_error'));
  if (caseId === 'kol-opinion-map') {
    const frame = document.querySelector('.kol-main iframe');
    window.addEventListener('message', event => {
      if (frame && event.source === frame.contentWindow && event.data?.type === 'ftshare:case-filter') record('filter');
    });
  }
  const root = document.querySelector('.ft-dashboard-content');
  if (root && window.IntersectionObserver && window.MutationObserver) {
    const observed = new Set();
    const intersection = new window.IntersectionObserver(entries => {
      if (document.visibilityState !== 'visible' ||
          !entries.some(entry => entry.isIntersecting && entry.target.isConnected)) return;
      record('chart_visible');
      intersection.disconnect();
      changes.disconnect();
      observed.clear();
    });
    const scan = () => {
      for (const element of observed) {
        if (element.isConnected) continue;
        intersection.unobserve(element);
        observed.delete(element);
      }
      for (const candidate of root.querySelectorAll(chartRoots[caseId])) {
        const element = candidate.closest('canvas, svg, img, iframe');
        if (!element || observed.has(element)) continue;
        observed.add(element);
        intersection.observe(element);
      }
    };
    const changes = new window.MutationObserver(scan);
    changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'aria-busy', 'hidden'] });
    scan();
    window.addEventListener('pagehide', () => { intersection.disconnect(); changes.disconnect(); observed.clear(); }, { once: true });
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') startCaseMetrics(window, document);
