import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('../../site/', import.meta.url));
const logo = `<img class="ft-brand-light" src="/library/ftshare-wordmark.svg" alt="" width="130" height="24"><img class="ft-brand-dark" src="/library/ftshare-wordmark-dark.svg" alt="" width="130" height="24">`;
const themeButton = `<button class="ft-theme-button" type="button" data-ft-theme-toggle aria-label="切换主题" hidden>
  <svg class="ft-theme-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M19 5l-1.4 1.4"/></svg>
  <svg class="ft-theme-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M20.8 14.2A9 9 0 0 1 9.8 3.2a9 9 0 1 0 11 11Z"/></svg>
</button>`;
const chartDirectories = {
  etf: /<nav class="chart-directory"[\s\S]*?<\/nav>/,
  vix: /<nav id="vixNav"[\s\S]*?<\/nav>/,
  'berkshire-13f': /<nav class="berkshire-chapters"[\s\S]*?<\/nav>/,
  basis: /<nav class="basis-page-links"[\s\S]*?<\/nav>/
};
const characters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = value => value.replace(/[&<>"']/g, character => characters[character]);

const caseIcons = {
  "/cases/kol-opinion-map/": "<path d=\"M4 4h16v11H9l-5 4zM8 8h8m-8 3h5\"/>",
  "/etf/": "<path d=\"M4 19V9m5 10V5m5 14v-7m5 7V8\"/>",
  "/vix/": "<path d=\"M2.5 13H7l3-8 4 14 3-8 1.5 2h3\"/>",
  "/basis/": "<path d=\"M3 15l5-6 5 2 8-7M3 20l5-5 5 2 8-6\"/>",
  "/cases/etf-divergence/": "<path d=\"M4 12h5l8-7h3m-3-2 3 2-2 3M9 12l8 7h3m-3-3 3 3-3 2\"/>",
  "/cases/sector-flow/": "<rect x=\"3\" y=\"4\" width=\"8\" height=\"7\" rx=\"1.6\"/><rect x=\"14\" y=\"4\" width=\"7\" height=\"11\" rx=\"1.6\"/><rect x=\"3\" y=\"14\" width=\"8\" height=\"6\" rx=\"1.6\"/><path d=\"M14 19h7\"/>",
  "/cases/berkshire-13f/": "<path d=\"M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6\"/>"
};
const genericIcon = '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 16v-4m5 4V7m5 9v-6"/>';

export function caseLinkContent(entry, title) {
  const icon = caseIcons[entry] ?? genericIcon;
  return `<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icon}</svg><span>${escapeHtml(title)}</span>`;
}

export function removeLegacyAttribution(html) {
  return html.replace(/<script\s+type="module"\s+src="\/assets\/attribution\.js(?:\?[^"]*)?"><\/script>/g, '');
}

export function addSiteNavigation(html, section, cases, activeCaseId) {
  const side = cases.length > 0;
  const current = isCurrent => isCurrent ? ' aria-current="page"' : '';
  const brand = `<a class="ft-nav-brand" href="/" aria-label="FtShare 首页 · 有智能的金融数据">${logo}<span class="ft-nav-slogan">有智能的金融数据</span></a>`;
  const communityLink = `<a class="ft-nav-community" href="/contribute/"${current(section === 'contribute')}>开源社区</a>`;
  const experience = `<a class="ft-nav-experience" data-ftshare-link="header_cta" href="https://ftai.chat/?utm_source=ftshare_fincase&amp;utm_medium=referral&amp;utm_campaign=ftshare-ecosystem" target="_blank" rel="noopener noreferrer"><span class="ft-nav-cta-prefix">即刻</span><span>体验 FtShare</span><span class="ft-nav-external" aria-hidden="true">↗</span></a>`;
  let chartLinks = '';
  if (section === 'etf' || section === 'vix') {
    html = html.replace(/<a class="official(?:-link)?"[^>]*href="https:\/\/ftai\.chat\/(?:ftshare)?(?:\?[^"]*)?"[^>]*>\s*即刻体验 FtShare[\s\S]*?<\/a>/, '');
  }
  if (chartDirectories[section]) {
    html = html.replace(chartDirectories[section], match => { chartLinks = match; return ''; });
    if (!chartLinks) throw new Error('Missing chart directory for ' + section);
    if (section === 'etf') html = html.replace(/<aside class="chart-sidebar"[\s\S]*?<\/aside>/, '')
      .replace(/<button class="nav-backdrop"[^>]*><\/button>/, '')
      .replace(/<nav class="section-nav"[\s\S]*?<\/nav>/, '');
  }
  if (section === 'etf') {
    const chapters = ['<a href="#radar" data-radar-link hidden>ETF 异动雷达</a>'];
    const groups = /<div class="directory-group"><a class="directory-section" href="#(part[123])">[^<]+<\/a>([\s\S]*?)<\/div>/g;
    for (const [, id, links] of chartLinks.matchAll(groups)) {
      const title = html.match(new RegExp(`aria-controls="${id}Content"><span class="section-number">[^<]+</span><span>([^<]+)</span>`))?.[1];
      if (!title || !html.includes(`id="${id}Content"`)) throw new Error('Missing ETF section ' + id);
      chapters.push(`<div class="ft-etf-group"><a class="ft-etf-section" href="#${id}">${escapeHtml(title)}</a><div class="ft-etf-chart-links" role="group" aria-label="${escapeHtml(title)}图表">${links}</div></div>`);
    }
    if (chapters.length !== 4) throw new Error('Expected three directory groups and the ETF radar');
    chartLinks = `<nav class="ft-etf-chapters" aria-label="本页章节">${chapters.join('')}</nav>`;
  }
  if (section === 'sector-flow') {
    const links = [...html.matchAll(/id="([a-z-]+)" data-chapter="([^"]+)"/g)]
      .map(([,id,label]) => `<a href="#${id}">${escapeHtml(label)}</a>`);
    chartLinks = `<nav class="sector-chapters" aria-label="板块资金动向目录">${links.join('')}</nav>`;
  }
  if (section === 'etf-divergence' && activeCaseId) {
    const chapters = [...html.matchAll(/<section id="([a-z][\w-]*)" data-title="([^"]+)">/g)];
    chartLinks = `<div class="ft-divergence-chapters" role="group" aria-label="背离信号目录">${chapters.map(([, id, title]) =>
      `<a href="#${id}">${escapeHtml(title)}</a>`).join('')}</div>`;
  }
  if (section === 'etf') html = html.replace(/<div class="top-line">[\s\S]*?(?=<div class="hero-heading")/, '');
  if (section === 'vix') html = html.replace(/<div class="topline">[\s\S]*?(?=<div class="hero")/, '');
  if (section === 'workbench') html = html.replace(/<button[^>]+id="theme"[^>]*>[^<]*<\/button>/, '')
    .replace(/<a class="brand"[^>]+href="\/"[\s\S]*?<\/a>/, '');
  const nav = `<header class="ft-nav">
    <div class="ft-nav-inner">
      ${brand}
      <div class="ft-nav-actions">${themeButton}${communityLink}${experience}</div>
    </div>
  </header>`;
  const caseGroup = kind => cases.filter(item => item.kind === kind).map(item => {
    const selected = item.id === activeCaseId;
    const title = item.navTitle ?? item.title;
    const chapters = selected && chartLinks ? `<div class="ft-case-chapters">${chartLinks}</div>` : '';
    return `<li class="ft-side-case"><a class="ft-case-link" href="${item.entry}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}"${current(selected)}>
      ${caseLinkContent(item.entry, title)}${kind === 'community' ? `<span><small>${escapeHtml(item.author)}</small></span>` : ''}</a>${chapters}</li>`;
  }).join('\n');
  const community = caseGroup('community');
  const sidebar = `<aside class="ft-side" id="ft-side" aria-label="金融案例">
    <div class="ft-side-panel">
      <div class="ft-side-scroll">
        <nav aria-label="站点导航">
          <h2 class="ft-side-title">金融案例</h2>
          <ul id="case-directory" class="ft-side-cases" aria-label="金融案例">
            ${caseGroup('local')}
            ${community}
          </ul>
        </nav>
      </div>
    </div>
  </aside>`;
  const metricsEnabled = process.env.FINCASE_METRICS_ENABLED === '1' && activeCaseId;
  if (metricsEnabled) html = removeLegacyAttribution(html);
  const caseMetrics = metricsEnabled
    ? '<script type="module" src="/library/case-metrics.js"></script>\n'
    : '';
  return html
    .replace('</head>', '<script src="/library/theme.js"></script>\n<link rel="stylesheet" href="/library/navigation.css">\n<script type="module" src="/library/navigation.js"></script>\n' + caseMetrics + '</head>')
    .replace(/<body\b([^>]*)>(\s*<a class="skip-link"[^>]*>[^<]*<\/a>)?/i, ($match, attributes, skip = '') =>
      `<body${attributes} data-ft-navigation="${section}"${metricsEnabled ? ' data-ft-case="' + escapeHtml(activeCaseId) + '"' : ''}${side ? ' data-ft-sidebar' : ''}>${skip}\n${nav}${side ? '\n<div class="ft-page-layout">\n' + sidebar + '\n<div class="ft-dashboard-content">' : ''}`)
    .replace('</body>', side ? '</div>\n</div>\n</body>' : '</body>');
}

export async function copyNavigationAssets(output) {
  const dest = join(output, 'library');
  await mkdir(dest, { recursive: true });
  await Promise.all([
    ...['navigation.css', 'navigation.js', 'case-metrics.js', 'theme.js', 'ftshare-wordmark.svg', 'ftshare-wordmark-dark.svg']
      .map(name => copyFile(join(directory, name), join(dest, name))),
    copyFile(new URL('../../cases/etf/src/assets/ftai-mark.svg', import.meta.url), join(dest, 'ftai-mark.svg'))
  ]);
}
