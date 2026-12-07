import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyGateway } from '../src/server/daily-gateway.mjs';

const date = '2020-01-02';
const embedded = {
  provider: 'Demo', presentation: 2, latest_market_date: date, latest_flow_date: date,
  history: { dates: [date] }, broad: { dates: [date] }, calendar: [date],
  minute_slots: ['09:31'], universe: [{ symbol: 'DEMO' }]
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

test('visitors receive the current snapshot immediately while one background read refreshes it', { timeout: 2000 }, async t => {
  const app = setup(t);
  const controller = new AbortController();
  const first = app.fetch('/api/board', controller.signal);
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
  await app.fetch();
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
  await app.fetch();
  app.advance(15000);
  await app.fetch();
  app.reads[1].resolve(published('new'));
  await app.tasks[1];
  app.reads[0].resolve(published('late'));
  await app.tasks[0];
  assert.equal(await (await app.fetch()).text(), 'new');
  assert.equal(app.reads.length, 2);
});
