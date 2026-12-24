// Shared by server-side FtShare readers. Callers select an endpoint and validate its data.
export const FTSHARE_GATEWAY = 'https://ftai.chat/ftshare-gateway';

const attribution = {
  utm_source: 'ftshare_fincase',
  utm_medium: 'referral',
  utm_campaign: 'ftshare-ecosystem'
};

export async function requestFtShare(path, key, init, timeoutMs, fetcher = fetch, {
  tool, read = response => response
} = {}) {
  if (!key || !path.startsWith('/') || path.includes('..')) throw new Error('Invalid FtShare request');
  const url = new URL(FTSHARE_GATEWAY + path);
  for (const [name, value] of Object.entries(attribution)) url.searchParams.set(name, value);
  const route = url.pathname.slice(new URL(FTSHARE_GATEWAY).pathname.length);
  const endpoint = /^(?:\/mcp|\/api\/v\d+\/market\/data(?:\/[a-zA-Z0-9_-]+)+)$/.test(route) ? route : 'unknown';
  const toolName = tool === undefined ? undefined : /^ft_v\d+_[a-z0-9_]{1,100}$/.test(tool) ? tool : 'unknown';

  let failed = false, limited = false;
  try {
    const response = await fetcher(url.href, {
      ...init,
      headers: { ...init.headers, FTSHARE_API_KEY: key },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs)
    });
    failed = !response.ok;
    limited = response.status === 429;
    return await read(response);
  } catch (error) {
    failed = true;
    limited ||= error?.code === 'rate_limited' || error?.code === 'quota_exceeded';
    throw error;
  } finally {
    // These are deltas, so concurrent collectors and Worker instances can be summed.
    console.log(JSON.stringify({
      event: 'ftshare_request', endpoint, tool: toolName,
      calls: 1, failures: Number(failed), rate_limited: Number(limited)
    }));
  }
}

export function retryDelay(value, now = Date.now()) {
  if (value === null || value === undefined || value === '') return null;
  const ms = /^\d+(\.\d+)?$/.test(String(value)) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.max(1000, ms) : null;
}
