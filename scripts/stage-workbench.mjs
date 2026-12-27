import { chartFeeds } from './lib/chips-display.mjs';
import { copyFile, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetFiles } from '../cases/workbench/src/http.js';
import { indexInstruments } from '../cases/workbench/src/templates.js';
import { addSiteNavigation } from './lib/site-navigation.mjs';

const root = fileURLToPath(new URL('../cases/workbench/', import.meta.url));
const requireEtf = createRequire(new URL('../cases/etf/package.json', import.meta.url));
const api = ['/api', '/api/catalog', '/api/instruments', '/api/search', '/api/dates', '/api/resolve'];

export async function stageWorkbench(directory, vix, cases, { divergence = null, basis = null, localDemo = false } = {}) {
  const { build } = requireEtf('esbuild');
  const authorPages = assetFiles.filter(([, , type]) => type === 'text/html');
  const pages = localDemo ? authorPages : [];
  const retiredPages = localDemo ? [] : authorPages.flatMap(([route]) => [route, route + '/']);
  if (localDemo) {
    await Promise.all(assetFiles.filter(([, , type]) => type !== 'text/html')
      .map(([route, filename]) => copyFile(join(root, 'public', filename), join(directory, route))));
  }
  const assets = await Promise.all(pages.map(async ([route, filename, type]) => [
    route, { file: addSiteNavigation(await readFile(join(root, 'public', filename), 'utf8'), 'workbench', cases), type }
  ]));
  const routes = api.concat(pages.map(([route]) => route));
  const retiredData = ['/vix/data/board.json', '/vix/data/view.json', '/cases/etf-divergence/market.json', '/etf-divergence/market.json'];
  const movedPages = ['/etf-divergence', '/sector-flow'];
  const authorized = {};
  if (divergence) {
    const { source, overview, engine } = divergence;
    authorized.etf = [{
      provider: source.provider, latest_flow_date: source.flowDate,
      history: { dates: overview.x, idx: overview.sse },
      broad: { dates: overview.x, total: overview.total, cats: Object.keys(overview.flows), series: overview.flows }
    }];
    authorized.index = [{ calendar: engine.x, series: indexInstruments.flatMap(({ id, symbol }) => {
      const values = engine['idx_' + symbol.slice(0, 6)];
      return values ? [{ id, symbol, records: engine.x.map((date, i) => ({ date, close: values[i] })) }] : [];
    }) }];
  }
  const worker = join(directory, '_worker.js');
  const scratch = await mkdtemp(join(tmpdir(), 'ftshare-case-worker-'));
  try {
    const etf = join(scratch, 'etf.mjs');
    await rename(worker, etf);
    await build({
      stdin: {
        contents: `
          import etf from ${JSON.stringify(etf)};
          import { createEngine } from ${JSON.stringify(join(root, 'src/engine.js'))};
          import { createRequestHandler } from ${JSON.stringify(join(root, 'src/http.js'))};
          import { limitPresentation } from ${JSON.stringify(fileURLToPath(new URL('./lib/presentation-access.mjs', import.meta.url)))};
          import { opinionPage, opinionPublication } from ${JSON.stringify(fileURLToPath(new URL('./lib/opinion-publication.mjs', import.meta.url)))};
          import { berkshireDisplay } from ${JSON.stringify(fileURLToPath(new URL('./lib/berkshire-display.mjs', import.meta.url)))};
          import { chartFeeds, chipDaily } from ${JSON.stringify(fileURLToPath(new URL('./lib/chips-display.mjs', import.meta.url)))};
          import { sectorDisplay } from ${JSON.stringify(fileURLToPath(new URL('./lib/sector-display.mjs', import.meta.url)))};
          import { forwardCaseMetrics } from ${JSON.stringify(fileURLToPath(new URL('./lib/case-metrics-proxy.mjs', import.meta.url)))};
          import { divergenceDaily } from ${JSON.stringify(fileURLToPath(new URL('./lib/divergence-display.mjs', import.meta.url)))};
          import { marketSnapshotWorker } from ${JSON.stringify(fileURLToPath(new URL('./lib/market-snapshot-publication.mjs', import.meta.url)))};
          const divergenceChart = ${JSON.stringify(divergence)};
          const assets = new Map(${JSON.stringify(assets)});
          const workbenchRoutes = new Set(${JSON.stringify(routes)});
          const retiredData = new Set(${JSON.stringify(retiredData)});
          const movedPages = ${JSON.stringify(movedPages)};
          const retiredPages = new Set(${JSON.stringify(retiredPages)});
          const vix = ${JSON.stringify(JSON.stringify(vix))};
          const authorized = ${JSON.stringify(authorized)};
          const basis = ${JSON.stringify(basis)};
          const localDemo = ${JSON.stringify(localDemo)};
          let workbench;
          const workbenchWorker = {
            async fetch(request, env, context) {
              const url = new URL(request.url);
              const path = url.pathname;
              if (path === '/api/case-metrics') return localDemo || ${JSON.stringify(process.env.FINCASE_METRICS_ENABLED !== '1')} ? new Response(null, { status: 404 }) : forwardCaseMetrics(request, env);
              if (!localDemo && chartFeeds.has(path)) return chipDaily(request,env,context,path);
              if (path === '/api/community/kol-publication') return opinionPublication(request, env);
              if (path === '/cases/kol-opinion-map/') return opinionPage(request, env);
              if (retiredPages.has(path)) {
                const target = new URL('/contribute/', url);
                for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
                  const value = url.searchParams.get(key);
                  if (value) target.searchParams.set(key, value);
                }
                return Response.redirect(target, 302);
              }
              if (path.startsWith('/api/berkshire-13f/')) return berkshireDisplay(request, env);
              if (path.startsWith('/cases/berkshire-13f/')) {
                const asset = path.slice('/cases/berkshire-13f/'.length);
                if (['', 'index.html', 'case.js', 'holdings-map.css'].includes(asset)) return env.ASSETS.fetch(request);
                return new Response(null, {status:404, headers:{'cache-control':'no-store'}});
              }
              const limited = limitPresentation(request, path);
              if (limited) return limited;
              if (path.startsWith('/api/sector-flow/')) return sectorDisplay(request, env.FTSHARE_CACHE);
              if (path === '/api/divergence/charts') return divergenceDaily(request, env.FTSHARE_CACHE, divergenceChart);
              if (path === '/api/basis/charts') {
                if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
                if (!basis) return new Response(null, { status: 404 });
                const code = new URL(request.url).searchParams.get('index');
                if (!Object.hasOwn(basis.series, code)) return new Response(null, { status: 400 });
                return new Response(request.method === 'HEAD' ? null : JSON.stringify({ date: basis.date, ...basis.series[code] }), {
                  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=120',
                    'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' }
                });
              }
              if (path === '/api/vix/charts') {
                if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
                return new Response(request.method === 'HEAD' ? null : vix, { headers: {
                  'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=120',
                  'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff'
                } });
              }
              if (retiredData.has(path)) {
                return new Response(null, { status: 410, headers: { 'cache-control': 'no-store' } });
              }
              const legacy = movedPages.find(base => path === base || path.startsWith(base + '/'));
              if (legacy) {
                const target = new URL(request.url);
                target.pathname = '/cases' + path + (path === legacy ? '/' : '');
                return Response.redirect(target, 301);
              }
              if (workbenchRoutes.has(path)) {
                workbench ||= createEngine(authorized, { includeSamples: localDemo })
                  .then(engine => createRequestHandler(engine, assets));
                const handler = await workbench.catch(() => {
                  workbench = undefined;
                  return null;
                });
                if (handler) return handler(request);
                return new Response('FtShare 行情待核验', { status: 503 });
              }
              return etf.fetch(request, env, context);
            }
          };
          export default localDemo ? workbenchWorker : marketSnapshotWorker(workbenchWorker);
        `,
        resolveDir: root
      },
      define: { __FTSHARE_LIVE_ONLY__: JSON.stringify(!localDemo) },
      outfile: worker, bundle: true, format: 'esm', platform: 'browser',
      target: 'es2022', minify: true, legalComments: 'inline'
    });
    const pagesRoutes = join(directory, '_routes.json');
    const config = JSON.parse(await readFile(pagesRoutes, 'utf8'));
    config.include.push(...routes.filter(route => !route.startsWith('/api/')), ...retiredPages);
    config.include.push(...retiredData.filter(path => !movedPages.some(base => path.startsWith(base + '/'))));
    config.include.push(...movedPages.flatMap(base => [base, base + '/*']));
    if (!localDemo) config.include.push(...chartFeeds.keys(), '/vix/data/health.json', '/vix/data/update-status.json');
    config.include.push('/cases/berkshire-13f/*', '/cases/kol-opinion-map/');
    await writeFile(pagesRoutes, JSON.stringify(config) + '\n');
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
