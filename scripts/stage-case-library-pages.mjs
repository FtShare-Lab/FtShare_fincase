import { copyFile, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preparePages } from '../cases/etf/scripts/lib/pages.mjs';
import { buildCaseLibrary, readCaseRegistry } from './build-case-library.mjs';
import { bundleViews } from './lib/bundle-views.mjs';
import { versionBrowserAssets } from './lib/browser-assets.mjs';
import { stageWorkbench } from './stage-workbench.mjs';
import { validateVixCharts } from './lib/vix-display.mjs';
import { validateBasisDisplay } from './lib/basis-display.mjs';
import { addSiteNavigation } from './lib/site-navigation.mjs';
import { validateMarketSnapshot } from '../cases/etf-divergence/scripts/market-snapshot.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const vixFrontend = join(root, 'cases/vix/frontend');
const vixAssets = ['style.css', 'app.js', 'math.js', 'data-status.js'];
const vixStatus = ['data/update-status.json', 'data/health.json'];

async function requireFile(path) {
  const file = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    throw new Error('缺少发布文件 ' + path);
  });
  if (!file.isFile()) throw new Error('发布文件须为普通文件 ' + path);
}

export async function checkCasePages(directory, cases) {
  await Promise.all(cases.map(async ({ id, entry }) => {
    try {
      await requireFile(join(directory, entry, 'index.html'));
    } catch (error) {
      throw new Error(`案例 ${id} 缺少有效的页面入口 ${entry}`, { cause: error });
    }
  }));
}

async function stageBasis(directory, cases, display) {
  const source = join(root, 'cases/basis/site');
  const path = join(directory, 'basis');
  const html = await readFile(join(source, display ? 'market.html' : 'unavailable.html'), 'utf8');
  const page = display ? addSiteNavigation(html, 'basis', cases, 'basis-monitor') : addSiteNavigation(html, 'basis-unavailable', cases);
  await Promise.all([
    writeFile(join(path, 'index.html'), page),
    ...(display ? ['basis.css', 'market.mjs', 'instruments.mjs'].map(name => copyFile(join(source, name), join(path, name))) : [])
  ]);
}

async function stageSectorFlow(directory, cases) {
  const frontend = join(root, 'cases/sector-flow/frontend');
  const output = join(directory, 'cases/sector-flow');
  await mkdir(output, { recursive: true });
  const html = await readFile(join(frontend, 'index.html'), 'utf8');
  await Promise.all(['chart.js', 'interface.js', 'live.js'].map(name =>
    copyFile(join(frontend, name), join(output, name))));
  await writeFile(join(output, 'index.html'), addSiteNavigation(html, 'sector-flow', cases, 'sector-flow'));
}

export async function stageCaseLibraryPages(vixDirectory, {
  buildDirectory = join(root, 'dist'), communityDirectory, marketSnapshot, basisProjection, allowDemo = false
} = {}) {
  const registry = await readCaseRegistry();
  const basis = basisProjection
    ? validateBasisDisplay(JSON.parse(await readFile(basisProjection, 'utf8')))
    : null;
  const divergence = marketSnapshot
    ? validateMarketSnapshot(JSON.parse(await readFile(marketSnapshot, 'utf8')))
    : null;
  let vixHtml = await readFile(join(vixFrontend, 'index.html'), 'utf8');
  const vix = validateVixCharts(JSON.parse(await readFile(join(vixDirectory, 'data/charts.json'), 'utf8')));
  const analytics = await lstat(join(vixDirectory, '../assets/attribution.js')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const attributionFiles = analytics ? ['assets/attribution.js', 'assets/analytics-catalog.js'] : [];
  if (!analytics) vixHtml = vixHtml.replace('<script type="module" src="/assets/attribution.js"></script>', '');
  await Promise.all([
    ...vixStatus.map(file => requireFile(join(vixDirectory, file))),
    ...attributionFiles.map(file => requireFile(join(vixDirectory, '..', file)))
  ]);

  await mkdir(buildDirectory, { recursive: true });
  const directory = await mkdtemp(join(buildDirectory, 'case-library-pages-'));
  try {
    const etf = await preparePages(join(root, 'cases/etf'), { destination: directory });
    if (etf.mode !== 'live' && !allowDemo) throw new Error('正式案例库需要 FtShare 实际行情构建');
    await mkdir(join(directory, 'etf'));
    await mkdir(join(directory, 'basis'));
    await mkdir(join(directory, 'vix'));
    const divergenceSource = join(root, 'cases/etf-divergence/site');
    const divergenceOutput = join(directory, 'cases/etf-divergence');
    await mkdir(divergenceOutput, { recursive: true });
    const localDemo = etf.mode === 'demo';
    let etfHtml = await readFile(join(directory, 'index.html'), 'utf8');
    if (analytics && !etfHtml.includes('src="/assets/attribution.js"')) {
      etfHtml = etfHtml.replace('</head>', '<script type="module" src="/assets/attribution.js"></script></head>');
    }
    const cases = await buildCaseLibrary(directory, { communityDirectory, divergence, basis, registry, localDemo, includeChips: !localDemo });
    const etfPage = addSiteNavigation(etfHtml, 'etf', cases, 'etf-flow');
    const entryScript = localDemo ? await readFile(join(root, 'site/entry.js'), 'utf8') : null;
    const home = entryScript ? etfPage.replace('<meta name="viewport"', () => `<script>${entryScript}</script>\n<meta name="viewport"`) : etfPage;
    await Promise.all([
      writeFile(join(directory, 'index.html'), home),
      writeFile(join(directory, 'etf/index.html'), etfPage),
      copyFile(join(directory, 'style.css'), join(directory, 'etf/style.css')),
      stageBasis(directory, cases, basis),
      stageSectorFlow(directory, cases),
      ...(divergence ? ['app.mjs', 'signal.mjs', 'study.mjs', 'charts.mjs', 'style.css'] : []).map(file =>
        copyFile(join(divergenceSource, file), join(divergenceOutput, file))),
      readFile(join(divergenceSource, divergence ? 'index.html' : 'unavailable.html'), 'utf8')
        .then(html => writeFile(join(divergenceOutput, 'index.html'), addSiteNavigation(html, 'etf-divergence', cases, divergence ? 'etf-divergence' : undefined))),
      ...vixAssets.map(file => copyFile(join(vixFrontend, file), join(directory, 'vix', file))),
      ...vixStatus.map(async file => {
        const destination = join(directory, 'vix', file);
        await mkdir(dirname(destination), { recursive: true });
        await copyFile(join(vixDirectory, file), destination);
      }),
      ...attributionFiles.map(file => copyFile(join(vixDirectory, '..', file), join(directory, file)))
    ]);
    await writeFile(join(directory, 'vix/index.html'), addSiteNavigation(vixHtml, 'vix', cases, 'vix-watch'));
    await writeFile(join(directory, 'robots.txt'), 'User-agent: *\nDisallow: /api/\nDisallow: /vix/data/\n');

    await checkCasePages(directory, [...registry, ...cases.filter(item => item.kind === 'community')]);
    const redirects = registry.filter(({ id, entry }) =>
      entry !== '/' + id + '/' && entry !== '/cases/' + id + '/')
      .map(({ id, entry }) => `/cases/${id} ${entry} 302`);
    redirects.push('/vix/assets/echarts.min.js /echarts.min.js 301');
    await writeFile(join(directory, '_redirects'), redirects.join('\n') + '\n');
    await stageWorkbench(directory, vix, cases, { basis, divergence, localDemo });
    if (!localDemo) {
      await bundleViews(directory, divergence);
      await versionBrowserAssets(directory);
    }
    return { ...etf, cases: cases.map(item => item.url) };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [flag, directory, ...rest] = process.argv.slice(2);
  if (flag !== '--vix' || !directory || rest.length) {
    throw new Error('用法 node scripts/stage-case-library-pages.mjs --vix <VIX 发布目录>');
  }
  const communityDirectory = process.env.FINCASE_COMMUNITY_DIR;
  console.log(JSON.stringify(await stageCaseLibraryPages(resolve(directory), {
    communityDirectory, marketSnapshot: process.env.FTSHARE_DIVERGENCE_SNAPSHOT,
    basisProjection: process.env.FTSHARE_BASIS_PROJECTION,
    allowDemo: process.env.FTSHARE_LOCAL_DEMO === '1'
  })));
}
