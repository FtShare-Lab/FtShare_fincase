import { readFile } from 'node:fs/promises';
import { addSiteNavigation, escapeHtml } from './lib/site-navigation.mjs';

const template = new URL('../cases/kol-opinion-map/frontend/index.html', import.meta.url);
const dataSlot = '<script src="./board-data.js"></script>';

export async function renderOpinionMap(cases, board) {
  const date = board.meta.date;
  const snapshot = { ...board, meta: { ...board.meta, dates: [date] } };
  const json = JSON.stringify(snapshot).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  const source = await readFile(template, 'utf8');
  if (source.split(dataSlot).length !== 2) throw new Error('Expected one opinion snapshot slot');
  const metrics = process.env.FINCASE_METRICS_ENABLED === '1' ? `<script>
document.addEventListener('change', event => {
  if (event.target.closest('select')) parent.postMessage({type:'ftshare:case-filter'}, '*');
});
document.addEventListener('click', event => {
  if (event.target.closest('#trendTabs button, [role="tab"]')) parent.postMessage({type:'ftshare:case-filter'}, '*');
});
</script>` : '';
  const child = source.replace('</body>', () => metrics + '</body>').replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">`)
    .replace(dataSlot, () => `<script>window.BOARD=${json};</script>`);
  const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>主播观点地图 · FtShare 社区</title>
<style>body{margin:0}.kol-main{min-width:0}.kol-main iframe{width:100%;height:calc(100dvh - var(--ft-nav-height) - 2 * var(--ft-rail-gap));min-height:360px;border:0;display:block}html[data-theme="dark"] .kol-main iframe{color-scheme:dark}html[data-theme="light"] .kol-main iframe{color-scheme:light}</style>
</head><body><main class="kol-main"><iframe title="主播观点地图" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" srcdoc="${escapeHtml(child)}"></iframe></main>
<script>
(() => {
 const frame = document.querySelector('.kol-main iframe');
 function sync() { frame.contentWindow.postMessage({type:'ftshare:theme',mode:document.documentElement.dataset.theme}, '*'); }
 frame.addEventListener('load', sync);
 window.addEventListener('message', e => {
   if (e.source !== frame.contentWindow) return;
   if (e.data?.type === 'ftshare:theme-ready') sync();
   if (e.data?.type === 'ftshare:opinion-date' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(e.data.date)) {
     const url = new URL(location.href);
     url.searchParams.set('date', e.data.date);
     location.assign(url);
   }
 });
 new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
 sync();
})();
</script></body></html>`;
  return addSiteNavigation(page, 'kol-opinion-map', cases, 'kol-opinion-map');
}
