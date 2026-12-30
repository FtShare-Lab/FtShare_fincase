import assert from 'node:assert/strict';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadAPIKey } from '../etf/scripts/lib/key.mjs';
import { project, getDepth, daySnapshot } from './depth.mjs';
export { project } from './depth.mjs';
import { basis, validDate } from '../../scripts/lib/market-snapshot-schema.mjs';
import { validateBasisDisplay } from '../../scripts/lib/basis-display.mjs';

const start = '2026-10-30';
// Both inputs contain only the chart projection. Keep the historical values as published.
export function withHistory(current, archive) {
  const series = {};
  assert(validDate(archive.date) && archive.date >= start, 'Historical projection must cover the cutover');
  for (const code of Object.values(basis)) {
    const old = archive.series[code];
    const next = current.series[code];
    assert(old && validDate(old.coverage) && old.coverage < start, 'Missing historical coverage for ' + code);
    const priorDays = old.daily.filter(row => row[0] < start);
    const priorMonths = old.monthly.filter(row => row[0].slice(0,7) < start.slice(0,7));
    assert(priorMonths.length && next.monthly[0][0].slice(0,7) === start.slice(0,7),
      'Missing monthly history or first month of FtShare depth data');
    series[code] = {
      coverage: old.coverage,
      daily: [...priorDays, ...next.daily].slice(-252),
      monthly: [...priorMonths, ...next.monthly]
    };
  }
  return validateBasisDisplay({...current, series});
}

async function collect(mode, output, through) {
  assert(['daily','projection'].includes(mode) && output && validDate(through) && through >= start,
    'Usage: node cases/basis/collect.mjs projection|daily OUTPUT [YYYY-MM-DD]');
  const secret = await loadAPIKey();
  const key = secret.startsWith('{') ? JSON.parse(secret).api_key : secret;
  assert(typeof key === 'string' && key.trim(), 'Set FTSHARE_API_KEY or FTSHARE_API_KEY_FILE');
  const futures = [], indices = [];
  for (let year = 2026; year <= Number(through.slice(0,4)); year++) {
    const from = year === 2026 ? start : year + '-01-01';
    const end = year === Number(through.slice(0,4)) ? through : year + '-12-31';
    const data = await getDepth(key, from, end);
    futures.push(...data.futures);
    indices.push(...data.index);
  }
  const view = project(futures, indices);
  let data;
  if (mode === 'projection') {
    assert(process.env.FTSHARE_BASIS_HISTORY, 'Set FTSHARE_BASIS_HISTORY to the accepted historical chart projection');
    data = withHistory(view, JSON.parse(await readFile(process.env.FTSHARE_BASIS_HISTORY, 'utf8')));
  }
  if (mode === 'daily') {
    assert.equal(view.date, through, 'No snapshot for the requested trading day');
    data = daySnapshot(view,-1);
  }
  const dest = resolve(output);
  const temp = await mkdtemp(join(dirname(dest), '.basis-'));
  try {
    await writeFile(join(temp,'output'), JSON.stringify(data,null,2) + '\n', {mode:0o600});
    await rename(join(temp,'output'), dest);
  } finally {
    await rm(temp,{recursive:true,force:true});
  }
  console.log('FtShare basis through ' + view.date + ' · ' + futures.length + ' contract quotes');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const today = new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  await collect(process.argv[2],process.argv[3],process.argv[4] ?? today);
}
