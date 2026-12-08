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
  const expected = { utm_source: 'ftshare_fincase', utm_medium: 'referral', utm_campaign: 'ftshare-ecosystem' };
  for (const [key, value] of Object.entries(expected)) {
    const values = url.searchParams.getAll(key);
    if (values.length !== 1 || values[0] !== value) {
      throw new Error('Invalid ' + key + ' in ' + location + ': ' + url.pathname);
    }
  }
}
