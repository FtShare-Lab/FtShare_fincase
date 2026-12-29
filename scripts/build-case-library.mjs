import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addSiteNavigation, copyNavigationAssets, escapeHtml } from './lib/site-navigation.mjs';
import { loadCommunityCases } from './lib/community-cases.mjs';
import { renderOpinionMap } from './render-opinion-map.mjs';

const repository = 'https://github.com/FTShare-Lab/FtShare_fincase';
const root = fileURLToPath(new URL('../', import.meta.url));
const requireEtf = createRequire(new URL('../cases/etf/package.json', import.meta.url));

function divergencePreview({ source, overview }) {
  const chart = requireEtf('echarts').init(null, null, { renderer: 'svg', ssr: true, width: 840, height: 420 });
  try {
    chart.setOption({
      animation: false,
      backgroundColor: '#fff',
      title: { text: '宽基 ETF 净申赎与上证指数', subtext: 'FtShare · 截至 ' + source.marketDate, left: 36, top: 24 },
      grid: { left: 72, right: 80, top: 125, bottom: 55 },
      xAxis: { type: 'category', data: overview.x.slice(-120), axisLabel: { hideOverlap: true } },
      yAxis: [
        { type: 'value', name: '净申赎（亿元）' },
        { type: 'value', name: '上证指数（点）', scale: true, splitLine: { show: false } }
      ],
      series: [
        { type: 'bar', data: overview.total.slice(-120), itemStyle: { color: ({ value }) => value > 0 ? '#cf454c' : '#138d71' } },
        { type: 'line', data: overview.sse.slice(-120), yAxisIndex: 1, showSymbol: false,
          lineStyle: { color: '#234776', width: 2 }, connectNulls: false }
      ]
    });
    return chart.renderToSVGString();
  } finally {
    chart.dispose();
  }
}

function basisPreview({ date, series }) {
  const rows = series['000300.SH'].daily.slice(-120);
  const chart = requireEtf('echarts').init(null, null, { renderer: 'svg', ssr: true, width: 840, height: 420 });
  try {
    chart.setOption({
      animation: false, backgroundColor: '#fff',
      title: { text: '沪深 300 年化基差', subtext: '内测数据 · 截至 ' + date, left: 36, top: 24 },
      grid: { left: 72, right: 40, top: 100, bottom: 55 },
      xAxis: { type: 'category', data: rows.map(row => row[0]), axisLabel: { hideOverlap: true } },
      yAxis: { type: 'value', axisLabel: { formatter: '{value}%' } },
      series: [{ type: 'line', showSymbol: false, connectNulls: false,
        lineStyle: { color: '#147467', width: 2 }, data: rows.map(row => row[2]) }]
    });
    return chart.renderToSVGString();
  } finally {
    chart.dispose();
  }
}

export function checkCaseRoutes(cases) {
  const owners = new Map();
  const reserved = new Set(['/create', '/workbench', '/preview', '/legacy', '/contribute']);
  for (const { id, entry } of cases) {
    for (const route of new Set([entry.slice(0, -1), '/cases/' + id])) {
      if (reserved.has(route) || /^\/(?:api|library|assets)(?:\/|$)/.test(route)) {
        throw new Error(`案例 ${id} 使用了站点保留路由 ${route}`);
      }
      if (owners.has(route)) {
        throw new Error(`案例路由重复 ${route}（${owners.get(route)}、${id}）`);
      }
      owners.set(route, id);
    }
  }
}

export async function readCaseRegistry() {
  const entries = JSON.parse(await readFile(join(root, 'site/cases.json'), 'utf8'));
  const ids = new Set();
  const cases = entries.map(entry => {
    if (!/^[a-z][a-z0-9-]*$/.test(entry.id) || ids.has(entry.id) ||
        !/^\/(?:[a-z0-9-]+\/)+$/.test(entry.entry) ||
        !/^cases\/(?:[a-z0-9-]+\/)+$/.test(entry.source) ||
        typeof entry.navTitle !== 'string' || !entry.navTitle.trim()) {
      throw new Error('无效或重复的案例登记 ' + entry.id);
    }
    ids.add(entry.id);
    return { ...entry, kind: 'local', preview: '/library/previews/' + entry.id + '.jpg' };
  });
  checkCaseRoutes(cases);
  await Promise.all(cases.map(async ({ id, source }) => {
    try {
      await readFile(join(root, source, 'README.md'), 'utf8');
    } catch (error) {
      throw new Error(`案例 ${id} 缺少源码说明 ${source}README.md`, { cause: error });
    }
  }));
  return cases;
}

async function writeCommunityCase(output, entry, board, cases) {
  const data = JSON.stringify(board).replaceAll('<', '\\u003c');
  const title = escapeHtml(entry.title);
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} · FtShare</title>
  <link rel="stylesheet" href="/author.css">
  <script defer src="/echarts.min.js"></script>
  <script type="module" src="/community-case.js"></script>
</head><body>
<main class="author-wrap author-main community-page">
  <header class="community-heading">
    <h1 id="preview-title">${title}</h1>
    <p>${escapeHtml(entry.description)}</p>
    <p id="preview-summary" class="muted">模拟样例</p>
    <p class="community-byline">作者 <strong>${escapeHtml(entry.author)}</strong>
      <a href="${entry.source}">查看源码</a>
      <a href="${escapeHtml(board.viewUrl)}">在工作台打开</a>
    </p>
  </header>
  <p id="case-status" class="feedback" role="status"></p>
  <div id="preview-charts" class="preview-charts" aria-busy="true"></div>
</main>
<script id="case-board" type="application/json">${data}</script>
</body></html>`;
  const folder = join(output, entry.entry);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'index.html'), addSiteNavigation(html, 'community', cases, entry.id));
}

export async function buildCaseLibrary(output, {
  communityDirectory = join(root, 'cases'), divergence, basis, localDemo = false, includeChips = false, registry
} = {}) {
  const [contribution, entries, css] = await Promise.all([
    readFile(join(root, 'site/contribute.html'), 'utf8'),
    registry ?? readCaseRegistry(),
    readFile(join(root, 'site/contribute.css'), 'utf8')
  ]);
  const previews = new Map([
    ['etf-divergence', () => divergencePreview(divergence)],
    ['basis-monitor', () => basisPreview(basis)],
    ['kline-radar', () => readFile(join(root, 'site/previews/kline-radar.svg'), 'utf8')],
    ['vix-watch', () => readFile(join(root, 'site/previews/vix-watch.svg'), 'utf8')]
  ]);
  const builtIn = entries.filter(item => item.dataKind !== 'sample' &&
    (item.id !== 'etf-divergence' || divergence) && (item.id !== 'basis-monitor' || basis))
    .map(item => previews.has(item.id) ? { ...item, preview: '/library/previews/' + item.id + '.svg' } : item);
  const community = localDemo ? await loadCommunityCases(communityDirectory, new Set(entries.map(item => item.id))) : [];
  checkCaseRoutes([...entries, ...community]);
  const cases = [...builtIn, ...community].map(({ board, ...item }) => ({
    ...item, url: '/cases/' + item.id, source: repository + '/tree/main/' + item.source
  }));
  // The runtime serves approved chip projections separately. Never copy the preview data directory.
  if (includeChips) {
    const radarIndex = cases.findIndex(item => item.id === 'kline-radar');
    cases.splice(radarIndex < 0 ? cases.length : radarIndex, 0, {id:'chips', kind:'local', entry:'/chips/', url:'/chips/', title:'筹码分布热图',
      source:repository + '/tree/main/cases/chips'});
    const source = join(root,'cases/chips/frontend');
    const target = join(output,'chips');
    await mkdir(target,{recursive:true});
    const html = await readFile(join(source,'index.html'),'utf8');
    await writeFile(join(target,'index.html'),addSiteNavigation(html,'chips',cases,'chips'));
    for (const file of ['chart.css','chart.js','engine.js']) await copyFile(join(source,file),join(target,file));
  }
  const catalogEntries = new Map(cases.map(item => [item.id, item]));
  await Promise.all([
    mkdir(join(output, 'library/previews'), { recursive: true }),
    mkdir(join(output, 'contribute'), { recursive: true })
  ]);
  await Promise.all([
    writeFile(join(output, 'contribute/index.html'), addSiteNavigation(contribution.replaceAll('<!-- REPOSITORY -->', repository), 'contribute', cases)),
    copyNavigationAssets(output),
    writeFile(join(output, 'library/contribute.css'), css),
    writeFile(join(output, 'library/catalog.json'), JSON.stringify({ version: 1, repository, origin: 'bundled', cases }, null, 2) + '\n'),
    ...builtIn.map(async item => writeFile(join(output, item.preview), previews.has(item.id)
      ? await previews.get(item.id)()
      : await readFile(join(root, 'site/previews', item.id + '.jpg')))),
    ...community.map(item => writeCommunityCase(output, catalogEntries.get(item.id), item.board, cases))
  ]);
  const radar = cases.find(item => item.id === 'kline-radar');
  if (radar) {
    const source = join(root, 'cases/kline-radar');
    const target = join(output, radar.entry);
    await mkdir(target, { recursive: true });
    const html = await readFile(join(source, 'index.html'), 'utf8');
    await writeFile(join(target, 'index.html'), addSiteNavigation(html, radar.id, cases, radar.id));
    for (const file of ['radar.css', 'app.mjs', 'chart.mjs', 'markers.mjs']) {
      await copyFile(join(source, file), join(target, file));
    }
  }
  const berkshire = cases.find(item => item.id === 'berkshire-13f');
  if (berkshire) {
    const source = join(root, 'cases/berkshire-13f/frontend');
    const target = join(output, berkshire.entry);
    await mkdir(target, { recursive: true });
    const html = await readFile(join(source, 'index.html'), 'utf8');
    await writeFile(join(target, 'index.html'), addSiteNavigation(html, berkshire.id, cases, berkshire.id));
    await Promise.all(['case.js', 'events.js', 'holdings-map.css'].map(name =>
      copyFile(join(source, name), join(target, name))));
  }
  const opinion = cases.find(item => item.id === 'kol-opinion-map');
  if (opinion) {
    const source = join(root, 'cases/kol-opinion-map/frontend');
    const target = join(output, opinion.entry);
    await mkdir(target, { recursive: true });
    const raw = await readFile(join(source, 'board-data.js'), 'utf8');
    const match = /^\s*window\.BOARD\s*=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(raw);
    if (!match) throw new Error('Invalid opinion snapshot assignment');
    const page = await renderOpinionMap(cases, JSON.parse(match[1]));
    await writeFile(join(target, 'index.html'), page);
  }
  return cases;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--opinion-candidate') {
    const [input, output] = process.argv.slice(3);
    const board = JSON.parse(await readFile(input, 'utf8'));
    await writeFile(output, await renderOpinionMap(await readCaseRegistry(), board));
  } else {
    const cases = await buildCaseLibrary(join(root, 'dist/case-library'), { localDemo: true });
    console.log(`Built ${cases.length} FtShare cases in dist/case-library`);
  }
}
