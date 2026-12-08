// Shared by server-side FtShare readers. Callers select an endpoint and validate its data.
export const FTSHARE_GATEWAY = 'https://ftai.chat/ftshare-gateway';

export function requestFtShare(path, key, init, timeoutMs, fetcher = fetch) {
  if (!key || !path.startsWith('/') || path.includes('..')) throw new Error('Invalid FtShare request');
  return fetcher(FTSHARE_GATEWAY + path, {
    ...init,
    headers: { ...init.headers, FTSHARE_API_KEY: key },
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs)
  });
}

export function retryDelay(value, now = Date.now()) {
  if (value === null || value === undefined || value === '') return null;
  const ms = /^\d+(\.\d+)?$/.test(String(value)) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.max(1000, ms) : null;
}
