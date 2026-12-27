export function insightsTarget(kind) {
  if (!['events', 'gateway'].includes(kind)) throw new Error('Unknown insights stream');
  return new URL('/api/fincase/' + kind, 'https://ftshare-fincase-insights.pages.dev');
}
