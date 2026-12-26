import { validCaseBatch } from '../../site/case-metrics.js';

import { insightsTarget } from './insights-target.mjs';

export async function forwardCaseMetrics(request, env, fetcher = fetch) {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  const url = new URL(request.url);
  if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
  if (!env.FINCASE_INSIGHTS_TOKEN) return new Response(null, { status: 503 });
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return new Response(null, { status: 415 });
  const length = Number(request.headers.get('content-length'));
  if (length > 1024) return new Response(null, { status: 413 });
  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const chunks = [];
  let size = 0, batch;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      chunks.push(value);
    }
    batch = JSON.parse(await new Blob(chunks).text());
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!validCaseBatch(batch)) return new Response(null, { status: 400 });
  try {
    const target = insightsTarget('events', env.FINCASE_INSIGHTS_EVENTS_URL);
    const result = await fetcher(target.href, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
      headers: { 'Content-Type': 'application/json', 'OAI-Sites-Authorization': 'Bearer ' + env.FINCASE_INSIGHTS_TOKEN },
      body: JSON.stringify(batch)
    });
    return new Response(null, { status: result.ok ? 204 : result.status === 400 ? 400 : 502 });
  } catch {
    return new Response(null, { status: 502 });
  }
}
