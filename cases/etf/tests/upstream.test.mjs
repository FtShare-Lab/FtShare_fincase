import test from 'node:test';
import assert from 'node:assert/strict';
import { createFTShare, retryDelay, limitedError } from '../src/server/ftshare.js';
import { requestFtShare } from '../src/server/provider-request.js';

const attribution = {
  utm_source: 'ftshare_fincase',
  utm_medium: 'referral',
  utm_campaign: 'ftshare-ecosystem'
};

function attributedUrl(value) {
  const url = new URL(value);
  assert.equal(url.origin, 'https://ftai.chat');
  for (const [name, expected] of Object.entries(attribution)) {
    assert.deepEqual(url.searchParams.getAll(name), [expected]);
  }
  return url;
}

function captureCalls(t) {
  const entries = [];
  t.mock.method(console, 'log', line => entries.push(JSON.parse(line)));
  return entries;
}

test('REST requests tag each call while retaining existing business parameters', async t => {
  const entries = captureCalls(t);
  let requests = 0;
  await requestFtShare('/api/v1/market/data/time/trading-calendar?symbol=000001.SZ&date=2026-12-24&utm_source=old&utm_source=duplicate',
    'test-only-key', {}, 1000, async (value, options) => {
      requests++;
      const url = attributedUrl(value);
      assert.equal(url.pathname, '/ftshare-gateway/api/v1/market/data/time/trading-calendar');
      assert.equal(url.searchParams.get('symbol'), '000001.SZ');
      assert.equal(url.searchParams.get('date'), '2026-12-24');
      assert.equal(options.headers.FTSHARE_API_KEY, 'test-only-key');
      assert.ok(!url.href.includes('test-only-key'));
      assert.equal(options.redirect, 'manual');
      return new Response('{}');
    });
  assert.equal(requests, 1);
  assert.deepEqual(entries, [
    { event: 'ftshare_request', endpoint: '/api/v1/market/data/time/trading-calendar', calls: 1, failures: 0, rate_limited: 0 }
  ]);
});

test('REST failures log only counts and do not retry', async t => {
  const entries = captureCalls(t);
  const fetchers = [
    async () => new Response('private response', { status: 429 }),
    async () => new Response('private malformed response'),
    async () => { throw Error('private error detail'); }
  ];
  for (const fetcher of fetchers) {
    await assert.rejects(requestFtShare('/api/v1/market/data/time/trading-calendar?symbol=private', 'test-only-key', {}, 1000, fetcher, {
      read: response => response.json()
    }));
  }
  assert.deepEqual(entries.map(({ endpoint, calls, failures, rate_limited }) =>
    [endpoint, calls, failures, rate_limited]), [
    ['/api/v1/market/data/time/trading-calendar', 1, 1, 1], ['/api/v1/market/data/time/trading-calendar', 1, 1, 0], ['/api/v1/market/data/time/trading-calendar', 1, 1, 0]
  ]);
  assert.doesNotMatch(JSON.stringify(entries), /private|test-only-key/);
});
test('429 distinguishes unknown throttling from explicit account quota and retains Retry-After', async () => {
  const limited=[]; const ft=createFTShare('test',async()=>new Response('wait',{status:429,headers:{'retry-after':'120'}}),{onLimit:e=>limited.push(e)});
  await assert.rejects(ft.call('read',{}),e=>e.code==='rate_limited'&&e.retryAfterMs===120000);
  assert.equal(limited.length,1); assert.equal(limitedError({code:'daily_quota_exceeded'}).code,'quota_exceeded');
  assert.equal(retryDelay('Thu, 12 Nov 2026 07:02:00 GMT',Date.parse('2026-11-12T07:00:00Z')),120000);
});
test('MCP business errors and truncated pages fail even when HTTP is 200', async t => {
  const entries = captureCalls(t);
  for (const code of ['rate_limited', 'truncated']) {
    const ft = createFTShare('test-only-key', async (url, o) => {
      assert.equal(attributedUrl(url).pathname, '/ftshare-gateway/mcp');
      const q = JSON.parse(o.body);
      if (q.method === 'notifications/initialized') return new Response(null, { status: 202 });
      const result = q.method === 'initialize' ? { protocolVersion: '2024-11-05' } : code === 'rate_limited' ? { isError: true, structuredContent: { error: { upstream_code: 429 } } } : { structuredContent: { data: [], metadata: { truncated: true } } };
      return new Response(JSON.stringify({ id: q.id, result }));
    });
    await assert.rejects(ft.call('ft_v1_example', { symbol: 'private-symbol' }), e => e.code === code);
  }
  assert.equal(entries.length, 6);
  assert.deepEqual(entries.filter(entry => entry.tool), [
    { event: 'ftshare_request', endpoint: '/mcp', tool: 'ft_v1_example', calls: 1, failures: 1, rate_limited: 1 },
    { event: 'ftshare_request', endpoint: '/mcp', tool: 'ft_v1_example', calls: 1, failures: 1, rate_limited: 0 }
  ]);
  assert.doesNotMatch(JSON.stringify(entries), /private-symbol|test-only-key/);
});
test('expired upstream sessions are renewed before retrying the safe read', async t => {
  const entries = captureCalls(t);
  let sessions = 0, calls = 0;
  const ft = createFTShare('test-only-key', async (url, o) => {
    assert.equal(attributedUrl(url).pathname, '/ftshare-gateway/mcp');
    const q = JSON.parse(o.body);
    if (q.method === 'initialize') return new Response(JSON.stringify({ id: q.id, result: { protocolVersion: '2024-11-05' } }), { headers: { 'mcp-session-id': 'session-' + ++sessions } });
    if (q.method === 'notifications/initialized') return new Response(null, { status: 202 });
    if (++calls === 1) return new Response('Session not found', { status: 404 });
    assert.equal(o.headers['Mcp-Session-Id'], 'session-2');
    return new Response(JSON.stringify({ id: q.id, result: { structuredContent: { data: [], metadata: {} } } }));
  });
  assert.deepEqual((await ft.call('ft_v1_example', {})).data, []); assert.equal(sessions, 2); assert.equal(calls, 2);
  assert.deepEqual(entries.filter(entry => entry.tool).map(entry => entry.failures), [1, 0]);
  assert.doesNotMatch(JSON.stringify(entries), /session-2/);
});
