export function dailyGateway(create, embedded) {
  const routes = new Set(['/api/board', '/api/health', '/api/live', '/api/cumulative']);
  const fallback = create({ seed: embedded });
  let current = { data: embedded, gateway: fallback, source: 'embedded' };
  let nextRead = 0;
  let generation = 0;
  let coldRetryAt = 0;

  async function reload(store, attempt) {
    try {
      const data = await store.get('etf:daily:display:v1', { type: 'json', cacheTtl: 60 });
      const previous = current.data;
      if (attempt !== undefined && attempt !== generation) return;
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
      // Keep serving the last verified snapshot if the store is unavailable.
    }
  }

  return { async fetch(req, env, ctx) {
    const path = new URL(req.url).pathname;
    if (!routes.has(path) || !env?.FTSHARE_CACHE) return fallback.fetch(req, env, ctx);
    const now = Date.now();
    if (current.source === 'embedded' && path !== '/api/live' && now >= coldRetryAt) {
      // Concurrent cold visitors may await their own store reads, never another request's I/O.
      const task = reload(env.FTSHARE_CACHE);
      ctx?.waitUntil?.(task);
      let timer;
      try {
        const timeout = new Promise(resolve => { timer = setTimeout(resolve, 2000); });
        await Promise.race([task, timeout]);
      } finally {
        clearTimeout(timer);
      }
      if (current.source === 'embedded') coldRetryAt = Date.now() + 5000;
    } else if (now >= nextRead) {
      // A later request can replace a stalled refresh without sharing the first request's promise.
      nextRead = now + 15000;
      const task = reload(env.FTSHARE_CACHE, ++generation);
      ctx?.waitUntil?.(task);
    }
    const snapshot = current;
    const response = await snapshot.gateway.fetch(req, env, ctx);
    const out = new Response(response.body, response);
    out.headers.set('x-ftshare-daily-source', snapshot.source);
    if (snapshot.source === 'embedded') out.headers.set('cache-control', 'no-store');
    return out;
  } };
}
