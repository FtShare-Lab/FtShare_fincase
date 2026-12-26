const origins = new Set([
  'https://superkline-insights.zippymarshmallow.chatgpt.site',
  'https://superkline-fincase-qa.zippymarshmallow.chatgpt.site'
]);

export function insightsTarget(kind, override) {
  if (!['events', 'gateway'].includes(kind)) throw new Error('Unknown insights stream');
  const path = '/api/fincase/' + kind;
  const target = new URL(override ?? [...origins][0] + path);
  const loopback = kind === 'gateway' && target.protocol === 'http:' && target.hostname === '127.0.0.1';
  if (!(origins.has(target.origin) || loopback) || target.href !== target.origin + path ||
      target.username || target.password) throw new Error('Invalid Fincase insights endpoint');
  return target;
}
