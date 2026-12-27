import { checkReferral } from '../lib/check-referral.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import { contributionFiles } from '../../cases/workbench/public/case-export.js';
import { createEngine } from '../../cases/workbench/src/engine.js';
import { stageCaseLibraryPages, checkCasePages } from '../stage-case-library-pages.mjs';
import { stageWorkbench } from '../stage-workbench.mjs';
import { addSiteNavigation } from '../lib/site-navigation.mjs';
import { startCaseMetrics } from '../../site/case-metrics.js';
import { forwardCaseMetrics } from '../lib/case-metrics-proxy.mjs';
import { loadCommunityCases } from '../lib/community-cases.mjs';
import { checkCaseRoutes, readCaseRegistry } from '../build-case-library.mjs';

test('live Pages redirects the former authoring pages and still serves the Agent API', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'ftshare-api-only-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, '_worker.js'), "export default { fetch() { return new Response(null, {status: 404}); } }");
  await writeFile(join(directory, '_routes.json'), JSON.stringify({ include: ['/api/*'], exclude: [] }));
  const dates = ['2026-11-26', '2026-11-27'];
  const divergence = {
    source: { provider: 'FtShare', flowDate: dates[1] },
    overview: { x: dates, total: [2, 4], sse: [3000, 3100], flows: {} },
    engine: { x: dates, idx_000001: [3000, 3100], idx_000300: [4000, 4100] }
  };
  await stageWorkbench(directory, {}, [], { divergence });
  const { default: worker } = await import(pathToFileURL(join(directory, '_worker.js')));
  const { include } = JSON.parse(await readFile(join(directory, '_routes.json'), 'utf8'));
  const origin = 'https://etf.jtxaionline.com';
  assert.ok(include.includes('/cases/etf-divergence/market.json'));
  assert.equal((await worker.fetch(new Request(origin + '/etf-divergence/market.json'))).status, 410);
  for (const slug of ['etf-divergence', 'sector-flow']) {
    const base = '/' + slug;
    assert.ok(include.includes(base) && include.includes(base + '/*'));
    assert.ok(!include.some(rule => rule !== base + '/*' && rule.startsWith(base + '/')));
    for (const suffix of ['', '/', '/style.css']) {
      const query = '?date=20261201&utm_source=ftshare_fincase';
      const redirect = await worker.fetch(new Request(origin + base + suffix + query));
      assert.equal(redirect.status, 301);
      assert.equal(redirect.headers.get('location'), origin + '/cases/' + slug + (suffix || '/') + query);
    }
  }
  assert.equal((await worker.fetch(new Request(origin + '/cases/etf-divergence/market.json'))).status, 410);
  for (const page of ['/create', '/workbench', '/preview', '/legacy']) {
    for (const path of [page, page + '/']) {
      assert.ok(include.includes(path));
      const response = await worker.fetch(new Request(origin + path + '?view=previous'));
      assert.equal(response.status, 302);
      assert.equal(response.headers.get('location'), origin + '/contribute/');
      const query = 'utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem';
      const tagged = await worker.fetch(new Request(origin + path + '?view=previous&' + query));
      assert.equal(tagged.headers.get('location'), origin + '/contribute/?' + query);
    }
  }
  await assert.rejects(readFile(join(directory, 'drafts.js')), { code: 'ENOENT' });
  const api = await worker.fetch(new Request(origin + '/api/catalog'));
  assert.equal(api.status, 200);
  assert.ok((await api.json()).datasets.some(dataset => dataset.id === 'etf'));
});

test('case referral links carry each attribution parameter exactly once', () => {
  const target = new URL('https://ftai.chat/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem');
  checkReferral(target.href, 'test');
  for (const key of target.searchParams.keys()) {
    const broken = new URL(target);
    broken.searchParams.delete(key);
    assert.throws(() => checkReferral(broken.href, 'test'), { message: new RegExp(key) });
    broken.searchParams.set(key, 'wrong');
    assert.throws(() => checkReferral(broken.href, 'test'), { message: new RegExp(key) });
    broken.searchParams.set(key, target.searchParams.get(key));
    broken.searchParams.append(key, target.searchParams.get(key));
    assert.throws(() => checkReferral(broken.href, 'test'), { message: new RegExp(key) });
  }
});

test('the case registry rejects duplicate entries, legacy aliases, and reserved routes', async () => {
  assert.equal((await readCaseRegistry()).find(item => item.id === 'etf-flow').navTitle, 'ETF 成交与申赎');
  const etf = { id: 'etf-flow', entry: '/etf/' };
  assert.throws(() => checkCaseRoutes([etf, { id: 'other', entry: '/etf/' }]), /案例路由重复 \/etf/);
  assert.throws(() => checkCaseRoutes([etf, { id: 'other', entry: '/cases/etf-flow/' }]), /案例路由重复 \/cases\/etf-flow/);
  assert.throws(() => checkCaseRoutes([{ id: 'other', entry: '/contribute/' }]), /站点保留路由/);
  assert.doesNotThrow(() => checkCaseRoutes([{ id: 'other', entry: '/cases/other/' }]));
});

test('the Pages entry check rejects a case without a built index', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'ftshare-case-entry-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const cases = [{ id: 'other', entry: '/cases/other/' }];
  await mkdir(join(directory, 'cases/other'), { recursive: true });
  await assert.rejects(checkCasePages(directory, cases), /案例 other 缺少有效的页面入口 \/cases\/other\//);
  await writeFile(join(directory, 'cases/other/index.html'), '<!doctype html><title>Case</title>');
  await checkCasePages(directory, cases);
});

test('the official Pages package keeps case pages, the library catalog and the workbench', async t => {
  const fixture = await mkdtemp(join(tmpdir(), 'ftshare-case-library-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const merged = join(fixture, 'merged');
  const engine = await createEngine();
  const example = engine.resolve(engine.catalog.presets.find(preset => preset.id === 'etf').config);
  const exported = contributionFiles(example, { slug: 'etf-example', author: '案例作者', description: '测试社区配置。' });
  for (const [name, content] of Object.entries(exported)) {
    const file = join(merged, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  const communityDirectory = join(merged, 'cases');
  const communityPath = join(communityDirectory, 'etf-example');
  await writeFile(join(communityPath, 'unpublished.js'), 'throw new Error("not part of a contribution");');
  await rm(join(communityPath, 'case.json'));
  assert.equal((await loadCommunityCases(communityDirectory, new Set()))[0].author, '案例作者');
  await writeFile(join(communityPath, 'case.json'), exported['cases/etf-example/case.json']);
  await writeFile(join(communityPath, 'view.json'), JSON.stringify({ ...example.config, records: [] }));
  await assert.rejects(loadCommunityCases(communityDirectory, new Set()), /不能包含数据明细/);
  await writeFile(join(communityPath, 'view.json'), exported['cases/etf-example/view.json']);
  const vixDirectory = join(fixture, 'vix');
  const day = '2026-11-27';
  const chartView = { calendar: [day], minDate: day, asOf: day,
    series: [{ id: 'csi300', records: [{ date: day, close: 4010, vix: 18 }] }],
    etfs: [{ id: 'csi300', symbol: '510300.SH', records: [{ date: day, close: 4.12, netFlow: 2 }] }] };
  const files = {
    'data/charts.json': JSON.stringify(chartView), 'data/view.json': '{}', 'data/update-status.json': '{}', 'data/health.json': '{}',
    '../assets/attribution.js': 'import "./analytics-catalog.js";', '../assets/analytics-catalog.js': '',
    'excluded.tmp': 'not a public asset'
  };
  for (const [name, content] of Object.entries(files)) {
    const path = join(vixDirectory, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }

  const { directory } = await stageCaseLibraryPages(vixDirectory, { buildDirectory: fixture, communityDirectory, allowDemo: true });
  const read = path => readFile(join(directory, path), 'utf8');
  assert.equal(await read('library/ftai-mark.svg'), await read('assets/ftai-mark.svg'));
  for (const mark of ['ftshare-wordmark.svg', 'ftshare-wordmark-dark.svg']) {
    assert.equal(await read('library/' + mark), await readFile(new URL('../../site/' + mark, import.meta.url), 'utf8'));
  }
  const home = await read('index.html');
  assert.match(home, /<h1>ETF 资金观测台/);
  assert.match(home, /data-attribution-product="a-share-etf-board"/);
  assert.equal(home.split('src="/assets/attribution.js"').length - 1, 1);
  assert.ok(home.indexOf('id="radar"') >= 0 && home.indexOf('id="radar"') < home.indexOf('id="part1"'));
  assert.equal(home.replace(/<script>if \(new URLSearchParams[\s\S]+?<\/script>\n/, ''), await read('etf/index.html'));
  const community = await read('cases/etf-example/index.html');
  assert.match(community, /作者 <strong>案例作者<\/strong>/);
  const rendered = JSON.parse(community.match(/id="case-board" type="application\/json">([^<]+)<\/script>/)[1]);
  assert.deepEqual(rendered.config, example.config);
  assert.ok(rendered.charts.some(chart => chart.data.series.length));
  await assert.rejects(read('cases/etf-example/unpublished.js'), { code: 'ENOENT' });
  assert.deepEqual((await readdir(join(directory, 'cases/berkshire-13f'))).sort(),
    ['case.js', 'events.js', 'holdings-map.css', 'index.html']);
  const opinion = await read('cases/kol-opinion-map/index.html');
  assert.match(opinion, /<iframe[^>]+sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"/);
  assert.equal(opinion.split('&lt;script&gt;window.BOARD=').length, 2);
  assert.match(opinion, /ftshare:theme-ready/);
  const berkshirePage = await read('cases/berkshire-13f/index.html');
  assert.match(berkshirePage, /内网数据，FtShare 数据接口待上线/);
  assert.doesNotMatch(berkshirePage, /dashboard-data|type="application\/json"|data:image\/png;base64/);
  const basis = await read('basis/index.html');
  assert.match(basis, /暂无基差快照/);
  assert.deepEqual(await readdir(join(directory, 'basis')), ['index.html']);
  await assert.rejects(read('library/previews/basis-monitor.jpg'), { code: 'ENOENT' });
  const basisProjection = join(fixture, 'chart-view.json');
  const series = {};
  for (const code of ['000016.SH', '000300.SH', '000905.SH', '000852.SH']) {
    const daily = [25, 26, 27].map(n => ['2026-11-' + n, 4000.1, n === 25 ? null : -n / 10,
      n === 25 && code === '000852.SH' ? null : -9.9, null]);
    series[code] = {coverage: code === '000852.SH' ? daily[1][0] : daily[0][0], daily, monthly: daily.slice(-1)};
  }
  await writeFile(basisProjection, JSON.stringify({date: day, series}));
  const withBasis = await stageCaseLibraryPages(vixDirectory, {
    buildDirectory: fixture, communityDirectory, allowDemo: true, basisProjection
  });
  const basisFile = path => readFile(join(withBasis.directory, path), 'utf8');
  const basisPage = await basisFile('basis/index.html');
  assert.match(basisPage, /内测数据 · FtShare 数据接口即将上线，敬请期待/);
  assert.doesNotMatch(basisPage, /合成样例|样例回测/);
  assert.match(await basisFile('library/previews/basis-monitor.svg'), /沪深 300 年化基差/);
  const basisEntry = JSON.parse(await basisFile('library/catalog.json')).cases.find(item => item.id === 'basis-monitor');
  assert.equal(basisEntry?.data, '内测数据 · FtShare 数据接口即将上线，敬请期待');
  await assert.rejects(basisFile('basis/basis.jsonl'), { code: 'ENOENT' });
  await assert.rejects(basisFile('basis/charts.json'), { code: 'ENOENT' });
  const { default: basisWorker } = await import(pathToFileURL(join(withBasis.directory, '_worker.js')));
  const query = code => `https://etf.jtxaionline.com/api/basis/charts?index=${code}`;
  const ih = await (await basisWorker.fetch(new Request(query('000016.SH')))).json();
  const im = await (await basisWorker.fetch(new Request(query('000852.SH')))).json();
  assert.deepEqual(ih.daily[0], ['2026-11-25', 4000.1, null, -9.9, null]);
  assert.deepEqual(im.daily[0], ['2026-11-25', 4000.1, null, null, null]);
  assert.equal(im.coverage, '2026-11-26');
  assert.equal(im.daily.at(-1)[2], -2.7);
  assert.equal((await basisWorker.fetch(new Request(query('unknown')))).status, 400);
  assert.equal((await basisWorker.fetch(new Request(query('000852.SH'), { headers: { 'sec-fetch-site': 'cross-site' } }))).status, 403);
  const divergence = await read('cases/etf-divergence/index.html');
  assert.match(divergence, /宽基 ETF 份额背离信号/);
  assert.match(divergence, /等待已核验的 FtShare 行情/);
  assert.match(divergence, /href="\/library\/navigation.css"/);
  assert.deepEqual(await readdir(join(directory, 'cases/etf-divergence')), ['index.html']);
  await assert.rejects(read('library/previews/etf-divergence.jpg'), { code: 'ENOENT' });
  await assert.rejects(read('cases/etf-divergence/data.js'), { code: 'ENOENT' });
  await assert.rejects(read('cases/synthetic-csi300-vix-observation/index.html'), { code: 'ENOENT' });
  assert.match(await read('vix/index.html'), /\/api\/vix\/charts/);
  await assert.rejects(read('vix/data/view.json'), { code: 'ENOENT' });
  await assert.rejects(read('vix/data/board.json'), { code: 'ENOENT' });
  assert.equal(await read('assets/attribution.js'), files['../assets/attribution.js']);
  assert.match(await read('vix/app.js'), /fetch\('\/api\/vix\/charts'/);
  for (const asset of ['app.js', 'math.js', 'style.css', 'data-status.js']) {
    assert.equal(await read('vix/' + asset), await readFile(new URL('../../cases/vix/frontend/' + asset, import.meta.url), 'utf8'));
  }
  await assert.rejects(read('vix/excluded.tmp'), { code: 'ENOENT' });
  const contribution = await read('contribute/index.html');
  assert.match(contribution, /FTShare-Lab\/FtShare_fincase\/blob\/main\/CONTRIBUTING\.md/);
  assert.match(contribution, /FTShare-Lab\/FtShare_fincase\/fork/);
  assert.ok(contribution.includes('href="https://ftai.chat/?utm_source=ftshare_fincase&amp;utm_medium=referral&amp;utm_campaign=ftshare-ecosystem"'));
  assert.match(contribution, /<h1>提交金融案例<\/h1>/);
  assert.doesNotMatch(contribution, /请勿附带原始行情|正式案例使用可追溯|模拟数据仅用于本地测试/);
  assert.match(contribution, /href="https:\/\/github.com\/FTShare-Lab\/FtShare_fincase\/compare\/test\.\.\.test\?expand=1"/);
  assert.match(contribution, /跨 Fork 比较/);
  assert.doesNotMatch(contribution, /工作台|我的草稿|准备提交|复制 PR 模板|href="\/(?:create|workbench|preview)/);
  await assert.rejects(read('library/contribute.js'), { code: 'ENOENT' });
  assert.equal(await read('_redirects'), '/cases/etf-flow /etf/ 302\n/cases/basis-monitor /basis/ 302\n/cases/vix-watch /vix/ 302\n/vix/assets/echarts.min.js /echarts.min.js 301\n');
  const caseRoutes = ['/etf/', '/cases/berkshire-13f/', '/cases/sector-flow/', '/cases/kol-opinion-map/', '/vix/', '/cases/etf-example/'];
  const linkPaths = html => [...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
  function checkNavigation(html, active) {
    for (const href of linkPaths(html)) checkReferral(href, active);
    const header = html.match(/<header class="ft-nav">([\s\S]+?)<\/header>/)?.[1];
    assert.ok(header);
    assert.equal(linkPaths(header)[0], '/');
    assert.match(header, /href="https:\/\/ftai\.chat\/\?utm_source=ftshare_fincase&amp;utm_medium=referral&amp;utm_campaign=ftshare-ecosystem"[^>]*><span class="ft-nav-cta-prefix">即刻<\/span><span>体验 FtShare<\/span>/);
    assert.doesNotMatch(header, /aria-controls="ft-side"/);
    assert.match(header, /class="ft-nav-slogan">有智能的金融数据<\/span>/);
    assert.match(header, /aria-label="FtShare 首页 · 有智能的金融数据"/);
    assert.match(header, /class="ft-brand-light" src="\/library\/ftshare-wordmark.svg"/);
    assert.match(header, /class="ft-brand-dark" src="\/library\/ftshare-wordmark-dark.svg"/);
    assert.match(header, /class="ft-nav-actions">[\s\S]*?<a class="ft-nav-community" href="\/contribute\/"(?: aria-current="page")?>开源社区<\/a><a class="ft-nav-experience"[^>]*>[\s\S]*?<\/a><\/div>/);
    assert.equal(header.includes('aria-current="page"'), active === '/contribute/');
    assert.equal((html.match(/data-ft-theme-toggle/g) ?? []).length, 1);
    assert.doesNotMatch(html, /data-theme-choice=|id="theme"/);
    const sidebar = html.match(/<aside class="ft-side"[\s\S]+?<\/aside>/)?.[0];
    assert.doesNotMatch(sidebar, /class="nav-toggle"/);
    assert.match(sidebar, /<ul id="case-directory" /);
    assert.ok(sidebar);
    assert.match(sidebar, /<h2 class="ft-side-title">金融案例<\/h2>/);
    assert.deepEqual([...sidebar.matchAll(/class="ft-case-link" href="([^"]+)"/g)].map(match => match[1]), caseRoutes);
    assert.equal(sidebar.match(/class="ft-case-link" href="([^"]+)"[^>]* aria-current="page"/)?.[1], caseRoutes.includes(active) ? active : undefined);
    assert.doesNotMatch(sidebar, /开源社区|href="\/contribute\/"/);
    assert.match(html, /href="\/library\/navigation.css"/);
    assert.equal((html.match(/体验 FtShare/g) ?? []).length, 1);
    assert.doesNotMatch(html, /class="ft-footer"/);
  }
  for (const [file, active] of [['index.html', '/etf/'], ['etf/index.html', '/etf/'], ['vix/index.html', '/vix/'],
    ['cases/berkshire-13f/index.html', '/cases/berkshire-13f/'], ['cases/sector-flow/index.html', '/cases/sector-flow/'], ['cases/etf-example/index.html', '/cases/etf-example/'],
    ['contribute/index.html', '/contribute/']]) checkNavigation(await read(file), active);
  for (const file of ['etf/index.html', 'vix/index.html']) {
    const chartPage = await read(file);
    assert.doesNotMatch(chartPage, /id="ft-side-(launch|close|backdrop)"/);
    const sidebar = chartPage.match(/<aside class="ft-side"[\s\S]*?<\/aside>/)?.[0];
    assert.match(sidebar, /aria-current="page">[\s\S]*?<\/a><div class="ft-case-chapters">/);
    assert.doesNotMatch(sidebar, /<details|当前案例目录/);
    if (file.startsWith('etf/')) {
      const chapters = sidebar.match(/<nav class="ft-etf-chapters"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
      assert.deepEqual(linkPaths(chapters), ['#radar', '#part1', '#chart', '#chartCum', '#chartTypCase', '#chartTypNorm',
        '#part2', '#chartAmt', '#chartNf', '#part3', '#chartDAmt', '#chartDNf', '#chartBroad']);
      for (const chapter of ['ETF 异动雷达', '盘中分钟观测', 'ETF 放量信号', '日度资金全景']) assert.ok(chapters.includes(chapter));
      assert.doesNotMatch(chartPage.replace(sidebar, ''), /class="ft-etf-chart-links"/);
    } else {
      assert.match(sidebar, /<div class="ft-case-chapters"><nav id="vixNav"/);
    }
    assert.doesNotMatch(chartPage, /class="(?:section-nav|chart-sidebar)"/);
  }

  let redirect;
  const legacyScript = home.match(/<script>(if \(new URLSearchParams[\s\S]+?)<\/script>/)[1];
  runInNewContext(legacyScript, {
    URLSearchParams,
    location: { hash: '#radar', search: '?utm_source=github', replace: url => { redirect = url; } }
  });
  assert.equal(redirect, undefined);
  runInNewContext(legacyScript, {
    URLSearchParams,
    location: { hash: '', search: '?view=existing-share', replace: url => { redirect = url; } }
  });
  assert.equal(redirect, '/workbench?view=existing-share');

  const { default: worker } = await import(pathToFileURL(join(directory, '_worker.js')));
  const origin = 'https://etf.jtxaionline.com';
  const assets = {
    async fetch(request) {
      assert.equal(new URL(request.url).pathname, '/library/catalog.json');
      return new Response(request.method === 'HEAD' ? null : await read('library/catalog.json'), {
        headers: { 'content-type': 'application/json' }
      });
    }
  };
  const catalog = await worker.fetch(new Request(origin + '/api/cases'), { ASSETS: assets });
  const data = await catalog.json();
  assert.equal(data.repository, 'https://github.com/FTShare-Lab/FtShare_fincase');
  assert.deepEqual(data.cases.map(item => item.entry), caseRoutes);
  assert.equal(data.cases.at(-1).author, '案例作者');
  for (const entry of data.cases.filter(item => item.preview)) {
    assert.ok(!home.includes(`src="${entry.preview}"`));
    const image = await readFile(join(directory, entry.preview));
    if (image.toString('utf8', 0, 4) === '<svg') {
      assert.match(image.toString(), /VIX 波动与资金/);
    } else {
      assert.deepEqual([...image.subarray(0, 3)], [255, 216, 255]);
    }
  }
  assert.equal(await (await worker.fetch(new Request(origin + '/api/cases', { method: 'HEAD' }), { ASSETS: assets })).text(), '');
  assert.equal((await worker.fetch(new Request(origin + '/api/cases', { method: 'POST' }), { ASSETS: assets })).status, 405);
  const health = await (await worker.fetch(new Request(origin + '/api/health'))).json();
  if (health.mode === 'demo') {
    await assert.rejects(stageCaseLibraryPages(vixDirectory, { buildDirectory: fixture, communityDirectory }), /正式案例库需要 FtShare 实际行情构建/);
  }
  assert.match(health.latest_flow_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Object.hasOwn(health, 'latest_market_date'));
  const request = (route, options) => worker.fetch(new Request(origin + route, options), { ASSETS: assets });
  const vix = await (await request('/api/vix/charts')).json();
  assert.deepEqual(vix.series[0].records[0], { date: day, close: 4010, vix: 18 });
  assert.deepEqual(vix.etfs[0].records[0], { date: day, close: 4.12, netFlow: 2 });
  assert.equal((await request('/vix/data/board.json')).status, 410);
  assert.equal((await request('/vix/data/view.json')).status, 410);
  assert.equal((await request('/api/vix/charts', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.match(await (await request('/create')).text(), /从空白开始/);
  assert.match(await (await request('/workbench')).text(), /保存草稿/);
  const preview = await (await request('/preview')).text();
  for (const path of ['/create', '/workbench', '/preview']) checkNavigation(await (await request(path)).text(), '/create');
  assert.match(preview, /FTShare-Lab\/FtShare_fincase\/fork/);
  assert.doesNotMatch(preview, /ftshare-dashboard-cases/);
  const workbench = await (await request('/api/catalog')).json();
  assert.ok(workbench.datasets.every(dataset => dataset.snapshots.every(snapshot => snapshot.mode === 'sample')));
  const resolveView = config => request('/api/resolve', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config)
  });
  const resolved = await resolveView(workbench.presets.find(preset => preset.id === 'etf').config);
  assert.equal(resolved.status, 200);
  const board = await resolved.json();
  assert.ok(board.charts.length > 0);
  assert.match(await (await request(board.viewUrl)).text(), /保存草稿/);
  const legacy = await (await resolveView(workbench.templates[0].example)).json();
  const legacySearch = new URL(legacy.viewUrl, origin).search;
  assert.match(await (await request('/workbench' + legacySearch)).text(), /src="\/app.js"/);
  const exportFiles = contributionFiles(board, { slug: 'etf-example', author: 'FtShare', description: '验证样例贡献包' });
  assert.deepEqual(Object.keys(exportFiles), ['cases/etf-example/README.md', 'cases/etf-example/view.json', 'cases/etf-example/case.json']);
  assert.deepEqual(JSON.parse(exportFiles['cases/etf-example/view.json']), board.config);
  assert.equal((await resolveView({ ...board.config, records: [{ nav: 123 }] })).status, 422);
  assert.throws(() => contributionFiles(board,
    { slug: 'basis-monitor', author: 'FtShare', description: '保留的案例地址' }), /新的英文案例标识/);
  assert.equal((await request('/api/load', { method: 'POST' })).status, 405);
});

test('sector and divergence chart reads share the burst guard and never initiate collection', async () => {
  const { limitPresentation } = await import('../lib/presentation-access.mjs');
  const { sectorDisplay } = await import('../lib/sector-display.mjs');
  const path = '/api/sector-flow/week';
  const req = new Request('https://example.org' + path, { headers: { 'cf-connecting-ip': '192.0.2.10' } });
  Object.defineProperty(req, 'cf', { value: {} });
  for (let i = 0; i < 12; i++) assert.equal(limitPresentation(req, path, 1000), null);
  assert.equal(limitPresentation(req, '/api/divergence/charts', 1001).status, 429);
  assert.equal(limitPresentation(req, path, 11001), null);
  assert.equal((await sectorDisplay(req, undefined)).status, 503);
  const write = new Request(req.url, {method:'POST'});
  assert.equal((await sectorDisplay(write, undefined)).status, 405);
});


test('Berkshire permits bounded same-origin views and fails closed without authorized storage', async () => {
  const { berkshireDisplay } = await import('../lib/berkshire-display.mjs');
  const origin = 'https://example.org';
  const base = origin + '/api/berkshire-13f/';
  const quarter = new Date().getUTCFullYear() + 'Q1';
  const same = { 'sec-fetch-site': 'same-origin' };
  const read = (path, headers = same, env = {}) => berkshireDisplay(new Request(base + path, { headers }), env);
  assert.equal((await read('calendar', {})).status, 403);
  assert.equal((await read('calendar', { ...same, 'sec-fetch-mode': 'navigate' })).status, 403);
  assert.equal((await read('calendar', { ...same, origin: 'https://example.net' })).status, 403);
  assert.equal((await read('quarter/' + quarter + '?range=all')).status, 404);
  assert.equal((await read('export')).status, 404);
  assert.equal((await read('positions/' + quarter + '/100')).status, 404);
  assert.equal((await read('calendar')).status, 503);
  assert.equal((await berkshireDisplay(new Request(base + 'calendar', { method: 'POST' }))).status, 405);
  const path = 'positions/' + quarter + '/1';
  const env = { BERKSHIRE_VIEW_PREFIX: 'test:', FTSHARE_CACHE: { async get(key) {
    assert.equal(key, 'test:' + path);
    return JSON.stringify({ page: 1, pages: 1, rows: [], unpublished: true });
  }}};
  const result = await read(path, same, env);
  assert.deepEqual(await result.json(), { page: 1, pages: 1, rows: [] });
  assert.match(result.headers.get('cache-control'), /no-store/);
  env.FTSHARE_CACHE.get = async () => JSON.stringify({ page: 1, pages: 1, rows: Array(9).fill([]) });
  assert.equal((await read(path, same, env)).status, 503);
  for (let page = 1; page <= 16; page++) {
    assert.notEqual((await read('positions/' + quarter + '/' + page)).status, 429);
  }
  const limited = await read('positions/' + quarter + '/17');
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
});


test('all eight case pages emit only fixed, deduplicated metrics through the same-origin endpoint', async t => {
  const old = process.env.FINCASE_METRICS_ENABLED;
  t.after(() => old === undefined ? delete process.env.FINCASE_METRICS_ENABLED : process.env.FINCASE_METRICS_ENABLED = old);
  process.env.FINCASE_METRICS_ENABLED = '1';
  const ids = ['etf-flow', 'vix-watch', 'basis-monitor', 'berkshire-13f', 'sector-flow', 'kol-opinion-map', 'etf-divergence', 'chips'];
  for (const caseId of ids) {
    const html = addSiteNavigation('<html><head><script type="module" src="/assets/attribution.js?v=old"></script></head><body><main></main></body></html>', 'community', [], caseId);
    assert.ok(!html.includes('attribution.js'));
    assert.ok(html.includes('data-ft-case="' + caseId + '"'));
    assert.ok(html.includes('/library/case-metrics.js'));
    const winEvents = new Map(), docEvents = new Map(), sent = [];
    const win = {
      crypto, location: {search: "?utm_source=GitHub&utm_medium=referral&utm_campaign=private&token=private"}, addEventListener: (event, fn) => winEvents.set(event, fn),
      setTimeout: () => 1, clearTimeout() {},
      fetch: async (path, init) => { assert.equal(path, '/api/case-metrics'); sent.push(JSON.parse(init.body)); }
    };
    const doc = {
      body: { dataset: { ftCase: caseId } }, documentElement: { dataset: {} }, visibilityState: 'visible',
      querySelector: () => null, addEventListener: (event, fn) => docEvents.set(event, fn)
    };
    startCaseMetrics(win, doc);
    const click = { target: { closest: selector => selector === 'a[href]' ? { href: 'https://ftai.chat/api-keys?key=private' } : null } };
    docEvents.get('click')(click);
    docEvents.get('click')(click);
    docEvents.get('change')({ target: { closest: () => ({ value: 'private-symbol' }) } });
    winEvents.get('pagehide')();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].caseId, caseId);
    assert.deepEqual(sent[0].utm, {source:"github",medium:"referral",campaign:"other"});
    assert.deepEqual(sent[0].events, ['visit','ftshare_key','filter']);
    assert.doesNotMatch(JSON.stringify(sent), /private/);
    const post = (body, origin = 'https://case.example') => new Request('https://case.example/api/case-metrics', {
      method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    const env = { FINCASE_WRITE:'fixture-token' };
    const upstream = async (url, init) => {
      assert.equal(new URL(url).pathname, '/api/fincase/events');
      assert.equal(init.redirect, 'manual');
      assert.equal(init.headers['Authorization'], 'Bearer fixture-token');
      assert.deepEqual(JSON.parse(init.body),sent[0]);
      return new Response(null,{ status: 204 });
    };
    assert.equal((await forwardCaseMetrics(post(sent[0]),env,upstream)).status,204);
    for (const utm of [{source:'private'}, {symbol:'github'}, ['github'], null]) {
      assert.equal((await forwardCaseMetrics(post({...sent[0],utm}),env,upstream)).status,400);
    }
    assert.equal((await forwardCaseMetrics(post({...sent[0],symbol:'private'}),env,upstream)).status,400);
    assert.equal((await forwardCaseMetrics(post(sent[0],'https://other.example'),env,upstream)).status,403);
    assert.equal((await forwardCaseMetrics(post(sent[0]),{},upstream)).status,503);
  }
});

test('insights destinations are restricted by origin and stream', async () => {
  const { insightsTarget } = await import('../lib/insights-target.mjs');
  for (const stream of ['events','gateway']) {
    assert.equal(insightsTarget(stream).href, 'https://ftshare-fincase-insights.pages.dev/api/fincase/' + stream);
  }
  assert.throws(() => insightsTarget('../summary'));
});

test('transient errors retry the identical batch and stop after success', async () => {
  const timers = [], bodies = [];
  const win = {
    crypto, addEventListener() {}, clearTimeout() {},
    setTimeout(fn) { return timers.push(fn); },
    async fetch(path, init) {
      bodies.push(init.body);
      if (bodies.length === 1) throw Error('offline');
      return { status: bodies.length === 2 ? 503 : 204 };
    }
  };
  startCaseMetrics(win, {
    body: { dataset: { ftCase: 'chips' } }, documentElement: { dataset: {} },
    visibilityState: 'visible', querySelector: () => null, addEventListener() {}
  });
  for (let i = 0; i < 3; i++) {
    timers.shift()();
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(timers.length, 0);
  assert.equal(bodies.length, 3);
  assert.equal(new Set(bodies).size, 1);
});

test('disabled instrumentation preserves the original page and rejects event writes', async t => {
  const old = process.env.FINCASE_METRICS_ENABLED;
  t.after(() => old === undefined ? delete process.env.FINCASE_METRICS_ENABLED : process.env.FINCASE_METRICS_ENABLED = old);
  delete process.env.FINCASE_METRICS_ENABLED;
  const html = addSiteNavigation('<html><head><script type="module" src="/assets/attribution.js"></script></head><body></body></html>', 'community', [], 'etf-flow');
  assert.ok(html.includes('attribution.js'));
  assert.ok(!html.includes('case-metrics.js'));
  for (const [enabled, localDemo, status] of [['0',false,404],['1',true,404],['1',false,503]]) {
    process.env.FINCASE_METRICS_ENABLED = enabled;
    const dir = await mkdtemp(join(tmpdir(), 'ftshare-metrics-'));
    t.after(() => rm(dir, { recursive:true, force:true }));
    await writeFile(join(dir, '_worker.js'), 'export default {fetch(){return new Response(null,{status:404})}}');
    await writeFile(join(dir, '_routes.json'), JSON.stringify({include:['/api/*'],exclude:[]}));
    await stageWorkbench(dir, {}, [], {localDemo});
    const {default: worker} = await import(pathToFileURL(join(dir, '_worker.js')));
    const req = new Request('https://case.example/api/case-metrics',{method:'POST',headers:{origin:'https://case.example'}});
    assert.equal((await worker.fetch(req, {})).status,status);
  }
});

test('chart visibility follows a replaced canvas and records only a visible chart', () => {
  const children = [], observed = new Set(), sent = [];
  let intersect, scan, flush;
  const win = {
    crypto, clearTimeout() {}, setTimeout(fn) { flush = fn; return 1; }, addEventListener() {},
    async fetch(path, init) { sent.push(JSON.parse(init.body)); },
    IntersectionObserver: class {
      constructor(callback) { intersect = callback; }
      observe(el) { observed.add(el); }
      unobserve(el) { observed.delete(el); }
      disconnect() { observed.clear(); }
    },
    MutationObserver: class {
      constructor(callback) { scan = callback; }
      observe() {}
      disconnect() {}
    }
  };
  const canvas = () => ({ isConnected: true, closest() { return this; } });
  const old = canvas(), replacement = canvas();
  children.push(old);
  startCaseMetrics(win, {
    body: {dataset:{ftCase:'etf-flow'}}, documentElement:{dataset:{}}, visibilityState:'visible',
    addEventListener() {}, querySelector: () => ({ querySelectorAll: () => children })
  });
  old.isConnected = false;
  children.splice(0, 1, replacement);
  scan();
  assert.deepEqual([...observed], [replacement]);
  intersect([{target:old, isIntersecting:true}]);
  assert.ok(observed.has(replacement));
  intersect([{target:replacement, isIntersecting:true}]);
  assert.equal(observed.size, 0);
  flush();
  assert.deepEqual(sent[0].events, ['visit','chart_visible']);
});

test('the metrics proxy rejects upstream redirects without forwarding credentials again', async () => {
  const request = new Request('https://case.example/api/case-metrics', {
    method: 'POST', headers: {origin:'https://case.example','content-type':'application/json'},
    body: JSON.stringify({id:crypto.randomUUID(),caseId:'chips',events:['visit']})
  });
  let calls = 0;
  const response = await forwardCaseMetrics(request,{FINCASE_WRITE:'fixture-token'},async (url, init) => {
    calls++;
    assert.equal(init.redirect, 'manual');
    return Response.redirect('https://other.example/', 307);
  });
  assert.equal(calls, 1);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('location'), null);
});
