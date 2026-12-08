import test from 'node:test';
import assert from 'node:assert/strict';
import { createGateway } from '../src/gateway.js';
import { dailyGateway } from '../src/server/daily-gateway.mjs';

const date = '2020-01-02';
const embedded = {
  provider: 'Demo', presentation: 2, latest_market_date: date, latest_flow_date: date,
  history: { dates: [date] }, broad: { dates: [date] }, calendar: [date],
  minutes: {}, minute_slots: ['09:31'], universe: [{ symbol: 'DEMO' }]
};
function published(id) {
  return { ...embedded, cloud_update: { archive_id: id, collected_at: date + 'T10:00:00Z' } };
}
function setup(t) {
  let clock = 0;
  t.mock.method(Date, 'now', () => clock);
  const reads = [], tasks = [];
  const env = { FTSHARE_CACHE: { get() {
    const read = Promise.withResolvers();
    reads.push(read);
    return read.promise;
  } } };
  const gateway = dailyGateway(({ seed }) => ({
    fetch: () => new Response(seed.cloud_update?.archive_id ?? 'initial')
  }), embedded);
  return { reads, tasks, advance(ms) { clock += ms; }, fetch(path = '/api/board', signal) {
    return gateway.fetch(new Request('https://example.test' + path, { signal }), env,
      { waitUntil(task) { tasks.push(task); } });
  } };
}

for (const path of ['/api/board', '/api/health']) {
  test(path + ' reads the published archive on the first request', async () => {
    const latest = { ...published('latest'), latest_market_date: '2020-01-03' };
    const gateway = dailyGateway(createGateway, embedded);
    const env = { FTSHARE_CACHE: { async get(key) {
      assert.equal(key, 'etf:daily:display:v1');
      return latest;
    } } };
    const response = await gateway.fetch(new Request('https://example.test' + path), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-ftshare-daily-source'), 'published');
    const data = await response.json();
    assert.deepEqual(data.cloud_update, latest.cloud_update);
    assert.equal(data.latest_market_date, latest.latest_market_date);
    assert.equal(data.latest_flow_date, latest.latest_flow_date);
  });
}

test('concurrent cold requests use independent reads without rolling back the archive', async t => {
  const app = setup(t);
  const board = app.fetch('/api/board');
  const health = app.fetch('/api/health');
  assert.equal(app.reads.length, 2);
  app.reads[1].resolve(published('latest'));
  assert.equal(await (await health).text(), 'latest');
  app.reads[0].resolve({ ...published('older'), latest_market_date: '2020-01-01' });
  assert.equal(await (await board).text(), 'latest');
});

test('a stalled cold read falls back after two seconds and can still complete', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = setup(t);
  const first = app.fetch('/api/board');
  t.mock.timers.tick(2000);
  const response = await first;
  assert.equal(await response.text(), 'initial');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  app.reads[0].resolve(published('next'));
  await app.tasks[0];
  assert.equal(await (await app.fetch('/api/health')).text(), 'next');
});

test('live visitors receive the current snapshot immediately during background refresh', { timeout: 2000 }, async t => {
  const app = setup(t);
  const controller = new AbortController();
  const first = app.fetch('/api/live', controller.signal);
  controller.abort();
  for (const response of [await first, await app.fetch('/api/live')]) {
    assert.equal(await response.text(), 'initial');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-ftshare-daily-source'), 'embedded');
  }
  assert.equal(app.reads.length, 1);
  app.reads[0].resolve(published('next'));
  await app.tasks[0];
  const refreshed = await app.fetch('/api/health');
  assert.equal(await refreshed.text(), 'next');
  assert.equal(refreshed.headers.get('x-ftshare-daily-source'), 'published');
  assert.equal(app.reads.length, 1);
});

test('a failed, regressive or incomplete refresh preserves the last published snapshot', async t => {
  const app = setup(t);
  await app.fetch('/api/live');
  app.reads[0].resolve(published('accepted'));
  await app.tasks[0];
  app.advance(60000);
  for (const value of [Error('offline'), { ...published('older'), latest_flow_date: '2020-01-01' },
    { ...published('incomplete'), history: { dates: [] } }]) {
    assert.equal(await (await app.fetch()).text(), 'accepted');
    const read = app.reads.at(-1);
    if (value instanceof Error) read.reject(value);
    else read.resolve(value);
    await app.tasks.at(-1);
    app.advance(14999);
    assert.equal(await (await app.fetch('/api/cumulative')).text(), 'accepted');
    assert.equal(app.reads.at(-1), read);
    app.advance(1);
  }
});

test('a superseded background read cannot replace a newer successful response', async t => {
  const app = setup(t);
  await app.fetch('/api/live');
  app.advance(15000);
  await app.fetch('/api/live');
  app.reads[1].resolve(published('new'));
  await app.tasks[1];
  app.reads[0].resolve(published('late'));
  await app.tasks[0];
  assert.equal(await (await app.fetch()).text(), 'new');
  assert.equal(app.reads.length, 2);
});
