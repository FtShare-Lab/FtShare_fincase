export function dailyGateway(create, embedded) {
  const routes = new Set(['/api/board', '/api/health', '/api/live', '/api/cumulative']);
  const fallback = create({ seed: embedded });
  let current = { data: embedded, gateway: fallback, source: 'embedded' };
  let nextRead = 0;
  let generation = 0;

  async function reload(store, attempt) {
    try {
      const data = await store.get('etf:daily:display:v1', { type: 'json', cacheTtl: 60 });
      const previous = current.data;
      if (attempt !== generation) return;
      if (data?.presentation !== 2 || !data.cloud_update?.archive_id || data.provider !== previous.provider ||
          ![data.history?.dates, data.broad?.dates, data.calendar, data.minute_slots, data.universe]
            .every(rows => Array.isArray(rows) && rows.length)) return;
      const previousTime = previous.cloud_update?.collected_at;
      if (typeof data.latest_market_date !== 'string' || typeof data.latest_flow_date !== 'string' ||
          data.latest_market_date < (previous.latest_market_date ?? '') ||
          data.latest_flow_date < (previous.latest_flow_date ?? '') ||
          !(Date.parse(data.cloud_update.collected_at) >= (previousTime ? Date.parse(previousTime) : -Infinity))) return;
      if (current.source !== 'published' || data.cloud_update.archive_id !== previous.cloud_update.archive_id) {
        current = { data, gateway: create({ seed: data }), source: 'published' };
      }
      nextRead = Date.now() + 60000;
    } catch {
      // Keep serving the last verified snapshot. The retry deadline was set before the read.
    }
  }

  return { async fetch(req, env, ctx) {
    if (!routes.has(new URL(req.url).pathname) || !env?.FTSHARE_CACHE) return fallback.fetch(req, env, ctx);
    const snapshot = current;
    const now = Date.now();
    if (now >= nextRead) {
      // A later request can replace a stalled refresh without sharing the first request's promise.
      nextRead = now + 15000;
      const task = reload(env.FTSHARE_CACHE, ++generation);
      ctx?.waitUntil?.(task);
    }
    const response = await snapshot.gateway.fetch(req, env, ctx);
    const out = new Response(response.body, response);
    out.headers.set('x-ftshare-daily-source', snapshot.source);
    if (snapshot.source === 'embedded') out.headers.set('cache-control', 'no-store');
    return out;
  } };
}
