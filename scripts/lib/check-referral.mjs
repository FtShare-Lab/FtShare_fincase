export function checkReferral(target, location) {
  if (!/^https?:\/\//i.test(target)) return;
  const url = new URL(target.replaceAll('&amp;', '&'));
  const productRepository = url.hostname === 'github.com' &&
    /^\/ftshare-lab\/ftshare-(python-sdk|mcp|skill)(?:\/|$)/i.test(url.pathname);
  const productDocs = url.hostname === 'market.ft.tech' && /^\/gateway\/doc(?:\/|$)/.test(url.pathname);
  const oldProductPage = url.hostname === 'ftai.chat' && ['/ftshare', '/me/profile'].includes(url.pathname.replace(/\/$/, ''));
  if (productDocs || oldProductPage) {
    throw new Error('Outdated FtShare link in ' + location + ': ' + url.origin + url.pathname);
  }
  const caseOrProduct = ['ftai.chat', 'etf.jtxaionline.com'].includes(url.hostname);
  if (!caseOrProduct && !productRepository) return;
  const sources = url.searchParams.getAll('utm_source');
  if (sources.length !== 1 || sources[0] !== 'ftshare_fincase') {
    throw new Error('Missing or conflicting FtShare referral in ' + location + ': ' + url.pathname);
  }
}
