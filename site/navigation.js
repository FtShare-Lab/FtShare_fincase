const prefetched = new Set();
let hoverTimer;

function prefetch(link) {
  if (!link || link.hasAttribute('aria-current') || navigator.connection?.saveData ||
      navigator.connection?.effectiveType?.endsWith('2g')) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin || url.pathname === location.pathname || prefetched.has(url.pathname)) return;
  prefetched.add(url.pathname);
  const hint = document.createElement('link');
  hint.rel = 'prefetch';
  hint.href = url.pathname;
  document.head.append(hint);
}

const internalLink = target => target instanceof Element
  ? target.closest('.ft-case-link, .ft-nav-community')
  : null;
document.addEventListener('pointerover', event => {
  const link = internalLink(event.target);
  if (event.pointerType !== 'mouse' || !link || link.contains(event.relatedTarget)) return;
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => prefetch(link), 100);
});
document.addEventListener('pointerout', event => {
  const link = internalLink(event.target);
  if (link && !link.contains(event.relatedTarget)) clearTimeout(hoverTimer);
});
document.addEventListener('focusin', event => prefetch(internalLink(event.target)));

const root = document.documentElement;
const colorScheme = matchMedia('(prefers-color-scheme: dark)');
const themeButton = document.querySelector('[data-ft-theme-toggle]');
const themePicker = matchMedia('(max-width: 940px) and (pointer: coarse)').matches ? null : document.querySelector('[data-ft-theme-picker]');
function updateThemeButton() {
  if (themePicker) themePicker.value = root.dataset.themeMode;
  const next = root.dataset.theme === 'dark' ? '浅色' : '深色';
  const label = '切换到' + next + '主题';
  themeButton.setAttribute('aria-label', label);
  themeButton.title = label;
}
function setTheme(mode) {
  root.dataset.themeMode = mode;
  root.dataset.theme = mode === 'system' ? (colorScheme.matches ? 'dark' : 'light') : mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', root.dataset.theme === 'dark' ? '#09171f' : '#f2f6f6');
  updateThemeButton();
  window.dispatchEvent(new CustomEvent('ftshare:theme-change'));
}
themeButton.hidden = Boolean(themePicker);
if (themePicker) {
  themePicker.hidden = false;
  themePicker.addEventListener('change', () => {
    const mode = themePicker.value;
    try { localStorage.setItem('ftshare-theme', mode); } catch {}
    setTheme(mode);
  });
}
themeButton.addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('ftshare-theme', next); } catch {}
  setTheme(next);
});
updateThemeButton();
// The ETF page also supports theme changes in its standalone build.
window.addEventListener('ftshare:theme-change', updateThemeButton);
if (document.body.dataset.ftNavigation !== 'etf') {
  colorScheme.addEventListener('change', () => {
    if (root.dataset.themeMode === 'system') setTheme('system');
  });
}

function syncTheme() {
  let mode;
  try { mode = localStorage.getItem('ftshare-theme'); } catch { return; }
  if (!['light','dark','system'].includes(mode)) return;
  const effective = mode === 'system' ? (colorScheme.matches ? 'dark' : 'light') : mode;
  if (mode !== root.dataset.themeMode || effective !== root.dataset.theme) setTheme(mode);
}
window.addEventListener('pageshow', syncTheme);
window.addEventListener('storage', event => {
  if (event.key === 'ftshare-theme') syncTheme();
});
const chapters = [...document.querySelectorAll('.ft-etf-chapters a')].map(link => ({
  link, target: document.getElementById(link.hash.slice(1))
}));
if (chapters.length) {
  const header = document.querySelector('.ft-nav');
  const desktop = matchMedia('(min-width: 941px)');
  const groups = [...document.querySelectorAll('.ft-etf-group')];
  const plots = chapters.filter(({ link, target }) => target && link.closest('.ft-etf-chart-links'));
  let frame;
  let preferred;
  for (const plot of plots) {
    // Charts in the same row share a scroll position.
    const select = () => { preferred = plot; scheduleChapterUpdate(); };
    plot.target.addEventListener('pointerenter', select);
    plot.link.addEventListener('click', select);
    if (plot.link.hash === location.hash) preferred = plot;
  }
  window.addEventListener('hashchange', () => {
    preferred = plots.find(plot => plot.link.hash === location.hash);
    scheduleChapterUpdate();
  });
  function updateChapter() {
    frame = undefined;
    const headerBottom = header.getBoundingClientRect().bottom;
    let current = chapters.findLast(({ target }) => {
      if (!target || !target.getClientRects().length) return false;
      const anchorOffset = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
      return target.getBoundingClientRect().top <= Math.max(headerBottom + 36, anchorOffset + 2);
    });
    let activeGroup;
    if (desktop.matches) {
      const focusLine = headerBottom + (innerHeight - headerBottom) * 0.32;
      let best = Infinity;
      for (const plot of plots) {
        const rect = plot.target.getBoundingClientRect();
        const visible = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, headerBottom);
        if (!rect.height || visible < Math.min(80, rect.height / 2)) continue;
        if (rect.top > innerHeight * 0.65) continue;
        const distance = Math.max(0, rect.top - focusLine, focusLine - rect.bottom);
        if (distance < best || (distance === best && plot === preferred)) {
          current = plot;
          activeGroup = plot.link.closest('.ft-etf-group');
          best = distance;
        }
      }
      if (!activeGroup && current?.link.closest('.ft-etf-chart-links')) {
        const section = current.target.closest('.part');
        current = chapters.find(item => item.target === section);
      }
    }
    for (const group of groups) {
      const expanded = group === activeGroup;
      group.toggleAttribute('data-current-group', expanded);
      const link = group.querySelector('.ft-etf-section');
      if (desktop.matches && link.getAttribute('aria-expanded') !== String(expanded)) link.setAttribute('aria-expanded', String(expanded));
      else if (!desktop.matches) link.removeAttribute('aria-expanded');
    }
    for (const chapter of chapters) {
      if (chapter === current) chapter.link.setAttribute('aria-current', 'location');
      else chapter.link.removeAttribute('aria-current');
    }
  }
  function scheduleChapterUpdate() {
    frame ??= requestAnimationFrame(updateChapter);
  }
  document.querySelectorAll('.section-toggle').forEach(button => button.addEventListener('click', scheduleChapterUpdate));
  window.addEventListener('scroll', scheduleChapterUpdate, { passive: true });
  window.addEventListener('resize', scheduleChapterUpdate);
  window.addEventListener('pageshow', scheduleChapterUpdate);
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(scheduleChapterUpdate);
    for (const { target } of chapters) if (target) observer.observe(target);
  }
  scheduleChapterUpdate();
}

const side = document.querySelector('aside.ft-side');
const header = document.querySelector('.ft-nav');
const actions = header?.querySelector('.ft-nav-actions');
const menu = side?.querySelector('.ft-side-cases');
const title = side?.querySelector('.ft-side-title');
if (side && header && actions && menu && title) {
  const layout = side.parentElement;
  const next = side.nextSibling;
  const touch = matchMedia('(max-width: 940px) and (pointer: coarse)');
  const narrow = matchMedia('(max-width: 940px)');
  const disclosure = menu.closest('details#case-menu');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'directory-toggle';

  const mobileIcon = '<span>金融案例</span><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>';
  const desktopIcon = '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/><path class="fold-chevron" d="m16.5 9-3 3 3 3"/></svg>';
  const community = actions.querySelector('.ft-nav-community');
  if (community) {
    const communityInMenu = community.cloneNode(true);
    communityInMenu.className = 'ft-menu-community';
    menu.after(communityInMenu);
  }
  menu.id = 'case-directory';
  let open;
  function setOpen(shown) {
    open = shown;
    const mobile = touch.matches;
    side.hidden = mobile && !open;
    menu.hidden = !mobile && narrow.matches && !open;
    document.body.toggleAttribute('data-directory-closed', !mobile && !open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? '收起金融案例' : '展开金融案例');
    if (!mobile) requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }
  function reset() {
    const mobile = touch.matches;
    if (mobile) {
      actions.prepend(toggle);
      header.append(side);
      if (disclosure) disclosure.open = true;
    } else {
      title.append(toggle);
      layout.insertBefore(side, next);
    }
    toggle.innerHTML = mobile ? mobileIcon : desktopIcon;
    toggle.setAttribute('aria-controls', mobile ? side.id : menu.id);
    setOpen(!mobile);
  }
  reset();
  toggle.onclick = () => setOpen(!open);
  side.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!touch.matches || !link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const destination = new URL(link.href);
    const samePage = destination.origin === location.origin && destination.pathname === location.pathname;
    if (samePage && !destination.hash && link.getAttribute('aria-current') === 'page') event.preventDefault();
    setOpen(false);
    if (samePage) toggle.focus({preventScroll:true});
  }, {capture:true});
  document.addEventListener('pointerdown', event => {
    if (touch.matches && open && !side.contains(event.target) && !toggle.contains(event.target)) setOpen(false);
  });
  header.addEventListener('keydown', event => {
    if (!touch.matches || event.key !== 'Escape' || !open) return;
    setOpen(false);
    toggle.focus({preventScroll:true});
  });
  touch.addEventListener('change', reset);
  narrow.addEventListener('change', () => { if (!touch.matches) setOpen(true); });
  window.addEventListener('pageshow', event => { if (event.persisted && touch.matches) setOpen(false); });
  window.addEventListener('blur', () => requestAnimationFrame(() => {
    if (touch.matches && document.activeElement instanceof HTMLIFrameElement) setOpen(false);
  }));
  setupSidebarResize(side);
}

function setupSidebarResize(sidebar) {
  if (!sidebar) return;
  const key = 'ftshare.caseSidebar.width';
  const defaultWidth = 240, minimum = 180;
  const desktop = matchMedia('(min-width: 941px)');
  const maximum = () => Math.min(420, Math.floor(document.documentElement.clientWidth * 0.36));
  let preferred = defaultWidth, drag = null, frame = 0;
  try {
    const stored = Number(localStorage.getItem(key));
    if (Number.isFinite(stored) && stored >= minimum && stored <= 420) preferred = stored;
  } catch {}

  const grip = document.createElement('div');
  grip.className = 'ft-side-resizer';
  grip.tabIndex = 0;
  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-orientation', 'vertical');
  grip.setAttribute('aria-label', '调整导航栏宽度');
  grip.setAttribute('aria-controls', sidebar.id);
  grip.setAttribute('aria-valuemin', String(minimum));
  grip.title = '拖动调整宽度，双击恢复默认宽度';
  sidebar.append(grip);

  function render() {
    if (!desktop.matches) return;
    const width = Math.min(maximum(), Math.max(minimum, Math.round(preferred)));
    sidebar.parentElement.style.setProperty('--ft-sidebar-width', width + 'px');
    grip.setAttribute('aria-valuemax', String(maximum()));
    grip.setAttribute('aria-valuenow', String(width));
    grip.setAttribute('aria-valuetext', width + ' 像素');
  }
  function setWidth(width) {
    preferred = Math.min(maximum(), Math.max(minimum, Math.round(width)));
    render();
    // Redraw dashboards that measure their canvases on window resize.
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      window.dispatchEvent(new Event('resize'));
    });
  }
  function save() {
    try { localStorage.setItem(key, String(preferred)); } catch {}
  }
  function finish(commit) {
    if (!drag) return;
    const previous = drag;
    drag = null;
    if (!commit) setWidth(previous.preferred);
    else save();
    document.body.removeAttribute('data-resizing-sidebar');
    if (grip.hasPointerCapture(previous.id)) grip.releasePointerCapture(previous.id);
  }
  grip.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    drag = {id:event.pointerId, x:event.clientX, width:sidebar.getBoundingClientRect().width, preferred};
    grip.setPointerCapture(event.pointerId);
    document.body.setAttribute('data-resizing-sidebar', '');
    event.preventDefault();
    grip.focus({preventScroll:true});
  });
  grip.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) setWidth(drag.width + event.clientX - drag.x);
  });
  grip.addEventListener('pointerup', event => {
    if (drag?.id === event.pointerId) finish(true);
  });
  grip.addEventListener('lostpointercapture', () => finish(false));
  grip.addEventListener('pointercancel', () => finish(false));
  grip.addEventListener('dblclick', () => { setWidth(defaultWidth); save(); });
  grip.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) { finish(false); return; }
    const width = Number(grip.getAttribute('aria-valuenow'));
    const widths = {ArrowLeft:width-10, ArrowRight:width+10, Home:minimum, End:maximum()};
    if (!Object.hasOwn(widths, event.key)) return;
    event.preventDefault();
    setWidth(widths[event.key]);
    save();
  });
  desktop.addEventListener('change', () => { if (!desktop.matches) finish(false); render(); });
  window.addEventListener('resize', render);
  window.addEventListener('pagehide', () => finish(false));
  render();
}
