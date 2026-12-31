import './style.css';
import { searchFast, search, shopping, vertical, resolveApiBase } from './api.js';
import {
  parseState, toSearchParams, buildEffectiveQuery, cleanSite, hasFilters, TABS,
} from './state.js';
import {
  resultCard, shoppingCard, mergeShoppingResults, offerComparisons, imageCard, videoCard, newsCard,
  spellNotice, intelligenceStrip, skeletonCards, skeletonImageGrid, errorState,
  emptyState, activeFilterChips, searchDropdownContent, initResultLinkPreconnect, preconnectResult,
} from './render.js';
// Goals/auth (incl. supabase-js) loads lazily in init below so search
// stays interactive without waiting on the auth bundle.

initResultLinkPreconnect(); // warm links on hover/touch as they render

const WEB_LIMIT = 24;
const VERTICAL_LIMIT = 30;

const els = {
  topbar: document.querySelector('.topbar'),
  brandLink: document.getElementById('brandLink'),
  heroSearchSlot: document.getElementById('heroSearchSlot'),
  searchWrap: document.getElementById('searchWrap'),
  form: document.getElementById('searchForm'),
  q: document.getElementById('q'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  searchKbd: document.getElementById('searchKbd'),
  searchDropdown: document.getElementById('searchDropdown'),
  loadingBar: document.getElementById('loadingBar'),
  shortcutsBtn: document.getElementById('shortcutsBtn'),
  shortcutsDialog: document.getElementById('shortcutsDialog'),
  shortcutsClose: document.getElementById('shortcutsClose'),
  backToTopBtn: document.getElementById('backToTopBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  goalsNavBtn: document.getElementById('goalsNavBtn'),
  backToSearchBtn: document.getElementById('backToSearchBtn'),
  tabs: [...document.querySelectorAll('#tabList [role="tab"]')],
  filters: document.getElementById('filters'),
  filtersSummaryLabel: document.getElementById('filtersSummaryLabel'),
  activeFilters: document.getElementById('activeFilters'),
  filterForm: document.getElementById('filterForm'),
  time: document.getElementById('timeFilter'),
  site: document.getElementById('siteFilter'),
  fileType: document.getElementById('fileTypeFilter'),
  filterClear: document.getElementById('filterClear'),
  status: document.getElementById('status'),
  notice: document.getElementById('notice'),
  shoppingStrip: document.getElementById('shoppingStrip'),
  results: document.getElementById('results'),
  cards: document.getElementById('cards'),
  pagination: document.getElementById('pagination'),
  prev: document.getElementById('prevBtn'),
  next: document.getElementById('nextBtn'),
  pageInfo: document.getElementById('pageInfo'),
  resultsRegion: document.getElementById('results-region'),
  apiEndpoint: document.getElementById('apiEndpoint'),
  lightbox: document.getElementById('imageLightbox'),
  lightboxImg: document.getElementById('lightboxImg'),
  lightboxTitle: document.getElementById('lightboxTitle'),
  lightboxSource: document.getElementById('lightboxSource'),
  lightboxLink: document.getElementById('lightboxLink'),
  lightboxClose: document.getElementById('lightboxClose'),
};

let state = parseState(location.search);
let runToken = 0;
let aborter = null;
let lastLimit = WEB_LIMIT;
let selectedResultIdx = -1;
let dropdownIdx = -1;

const HISTORY_KEY = 'intentforge_recent_searches';
const MAX_HISTORY = 12;

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.trim()) : [];
  } catch {
    return [];
  }
}

function saveQueryToHistory(q) {
  const trimmed = (q || '').trim();
  if (!trimmed) return;
  try {
    const next = [trimmed, ...loadHistory().filter((x) => x.toLowerCase() !== trimmed.toLowerCase())].slice(0, MAX_HISTORY);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
}

function clearHistory() {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    /* ignore storage errors */
  }
}

function renderDropdown() {
  if (!els.searchDropdown) return;
  els.searchDropdown.innerHTML = searchDropdownContent(loadHistory(), els.q.value);
  dropdownIdx = -1;
}

function openDropdown() {
  if (!els.searchDropdown) return;
  renderDropdown();
  els.searchDropdown.hidden = false;
  els.q.setAttribute('aria-expanded', 'true');
}

function closeDropdown() {
  if (!els.searchDropdown) return;
  els.searchDropdown.hidden = true;
  els.q.setAttribute('aria-expanded', 'false');
  els.q.removeAttribute('aria-activedescendant');
  dropdownIdx = -1;
}

function moveDropdownSelection(delta) {
  if (!els.searchDropdown || els.searchDropdown.hidden) return false;
  const items = [...els.searchDropdown.querySelectorAll('.dropdown-item')];
  if (!items.length) return false;
  if (dropdownIdx < 0) {
    dropdownIdx = delta > 0 ? 0 : items.length - 1;
  } else {
    dropdownIdx = (dropdownIdx + delta + items.length) % items.length;
  }
  for (const [i, item] of items.entries()) {
    const active = i === dropdownIdx;
    item.classList.toggle('is-active', active);
    item.setAttribute('aria-selected', String(active));
  }
  const activeItem = items[dropdownIdx];
  if (activeItem && activeItem.id) els.q.setAttribute('aria-activedescendant', activeItem.id);
  else els.q.removeAttribute('aria-activedescendant');
  return true;
}

const THEME_MODES = ['auto', 'light', 'dark'];
const THEME_LABELS = { auto: 'Auto', light: 'Light', dark: 'Dark' };

function syncThemeColorMeta(mode) {
  const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
  if (!metas.length) return;
  if (mode === 'light') {
    for (const m of metas) m.setAttribute('content', '#f9fafb');
  } else if (mode === 'dark') {
    for (const m of metas) m.setAttribute('content', '#09090b');
  } else {
    for (const m of metas) {
      const media = m.getAttribute('media') || '';
      m.setAttribute('content', media.includes('dark') ? '#09090b' : '#f9fafb');
    }
  }
}

function applyTheme(mode) {
  const valid = THEME_MODES.includes(mode) ? mode : 'auto';
  if (valid === 'auto') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', valid);
  }
  syncThemeColorMeta(valid);
  try {
    localStorage.setItem('intentforge_theme', valid);
  } catch {
    /* ignore storage errors */
  }
  if (els.themeToggleBtn) {
    els.themeToggleBtn.textContent = `Theme: ${THEME_LABELS[valid]}`;
    els.themeToggleBtn.dataset.themeMode = valid;
  }
}

function initTheme() {
  let saved = 'auto';
  try {
    saved = localStorage.getItem('intentforge_theme') || 'auto';
  } catch {
    saved = 'auto';
  }
  applyTheme(saved);
}

function placeSearchForm(inHero) {
  const target = els.searchWrap || els.form;
  if (!target || !els.heroSearchSlot || !els.topbar || !els.brandLink) return;
  if (inHero) {
    if (target.parentElement !== els.heroSearchSlot) {
      els.heroSearchSlot.appendChild(target);
    }
  } else if (target.parentElement !== els.topbar) {
    els.brandLink.insertAdjacentElement('afterend', target);
  }
}

function syncSearchInputUi() {
  const hasVal = Boolean(els.q.value);
  if (els.clearSearchBtn) els.clearSearchBtn.hidden = !hasVal;
  if (els.searchKbd) els.searchKbd.hidden = hasVal || document.activeElement === els.q;
}

function syncFilterUi() {
  const count = [state.time, cleanSite(state.site), state.fileType].filter(Boolean).length;
  if (els.filtersSummaryLabel) {
    els.filtersSummaryLabel.textContent = count > 0 ? `Filters (${count})` : 'Filters';
  }
  if (els.activeFilters) {
    const chipsHtml = activeFilterChips(state);
    els.activeFilters.innerHTML = chipsHtml;
    els.activeFilters.hidden = !chipsHtml;
  }
}

function setLoading(loading) {
  if (els.loadingBar) {
    els.loadingBar.classList.toggle('is-loading', Boolean(loading));
  }
}

function clearResultSelection() {
  selectedResultIdx = -1;
  for (const el of document.querySelectorAll('.result-card.is-selected')) {
    el.classList.remove('is-selected');
  }
}

function moveResultSelection(delta) {
  const cards = [...document.querySelectorAll('#results .result-card')];
  if (!cards.length) return;
  if (selectedResultIdx < 0) {
    selectedResultIdx = delta > 0 ? 0 : cards.length - 1;
  } else {
    selectedResultIdx = Math.max(0, Math.min(cards.length - 1, selectedResultIdx + delta));
  }
  for (const [i, card] of cards.entries()) {
    card.classList.toggle('is-selected', i === selectedResultIdx);
  }
  const active = cards[selectedResultIdx];
  if (active) active.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function syncControls() {
  els.q.value = state.q || '';
  els.time.value = state.time || '';
  els.site.value = state.site || '';
  els.fileType.value = state.fileType || '';
  setTabUi(state.tab);
  syncSearchInputUi();
  syncFilterUi();
}

function syncUrl(push = true) {
  const params = toSearchParams(state);
  const apiBase = new URLSearchParams(location.search).get('apiBase');
  if (apiBase) params.set('apiBase', apiBase);
  const url = `${location.pathname}${params.toString() ? `?${params}` : ''}`;
  if (push) history.pushState(null, '', url);
  else history.replaceState(null, '', url);
}

function setTabUi(tab) {
  for (const btn of els.tabs) {
    const active = btn.dataset.tab === tab;
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
  }
}

function setStatus(text) {
  els.status.textContent = text;
}

function clearRegions() {
  els.notice.innerHTML = '';
  els.shoppingStrip.innerHTML = '';
  els.results.innerHTML = '';
  els.cards.innerHTML = '';
  els.cards.className = 'cards-region';
  els.pagination.hidden = true;
}

function failure(e, token) {
  if (token !== runToken) return;
  if (e && e.name === 'AbortError') return;
  setLoading(false);
  clearRegions();
  els.results.innerHTML = errorState(e && e.message ? e.message : 'The search service could not be reached.');
  setStatus('Search failed. Use Try again to retry.');
  document.body.classList.add('has-results');
  placeSearchForm(false);
}

function renderShoppingStrip(shop) {
  if (!shop || !Array.isArray(shop.results) || shop.results.length === 0) {
    els.shoppingStrip.innerHTML = '';
    return;
  }
  const cards = shop.results.map(shoppingCard).join('');
  const comps = offerComparisons(shop.offer_comparisons);
  els.shoppingStrip.innerHTML = `<h2>Shopping</h2><div class="shop-grid">${cards}</div>${comps}`;
}

async function runSearch({ resetOffset = true } = {}) {
  const token = ++runToken;
  if (aborter) aborter.abort();
  aborter = new AbortController();
  const signal = aborter.signal;

  if (resetOffset) {
    state.offset = 0;
    state.snapshotId = null;
  }
  syncUrl(false);

  if (!state.q.trim()) {
    setLoading(false);
    clearRegions();
    document.body.classList.remove('has-results');
    placeSearchForm(!document.body.classList.contains('is-goals'));
    setStatus('');
    syncFilterUi();
    return;
  }
  if (document.body.classList.contains('is-goals')) {
    window.dispatchEvent(new CustomEvent('intentforge:close-goals'));
  }
  document.body.classList.add('has-results');
  placeSearchForm(false);
  closeDropdown();
  saveQueryToHistory(state.q);
  syncFilterUi();
  clearResultSelection();
  const effectiveQ = buildEffectiveQuery(state);
  clearRegions();
  if (state.tab === 'images') {
    els.cards.className = 'media-grid';
    els.cards.innerHTML = skeletonImageGrid(10);
  } else {
    els.results.innerHTML = skeletonCards(5);
  }
  setLoading(true);
  setStatus('Searching…');

  try {
    if (state.tab === 'web' || state.tab === 'shopping') {
      const fullPromise = search(
        effectiveQ,
        { limit: WEB_LIMIT, offset: state.offset, snapshotId: state.snapshotId },
        { signal },
      );
      let fullDone = false;
      const renderShopView = (strip, shop) => {
        const shopResults = mergeShoppingResults(strip && strip.results, shop && shop.results);
        const comparisons = [
          ...(Array.isArray(strip && strip.offer_comparisons) ? strip.offer_comparisons : []),
          ...(Array.isArray(shop && shop.offer_comparisons) ? shop.offer_comparisons : []),
        ];
        if (shopResults.length) {
          els.results.innerHTML = `<div class="shop-grid">${shopResults.map(shoppingCard).join('')}</div>`;
          els.results.insertAdjacentHTML('beforeend', offerComparisons(comparisons));
          setStatus(`Shopping results for “${state.q}” · ${shopResults.length} results`);
        } else {
          // Empty state only when both /shopping and /search.shopping return nothing.
          els.results.innerHTML = emptyState(state.q, { hasActiveFilters: hasFilters(state), tab: state.tab });
          setStatus(`No shoppable results for “${state.q}”`);
        }
      };

      if (state.tab === 'shopping') {
        let shopRendered = false;
        const shopPromise = shopping(effectiveQ, {
          limit: lastLimit || WEB_LIMIT,
          offset: state.offset || 0,
          snapshotId: state.snapshotId,
        }, { signal });
        shopPromise
          .then((shop) => {
            if (token !== runToken || fullDone) return;
            renderShopView(null, shop);
            shopRendered = true;
          })
          .catch(() => { /* handled via Promise.allSettled below */ });

        const [fullRes, shopRes] = await Promise.allSettled([fullPromise, shopPromise]);
        fullDone = true;
        if (token !== runToken) return;
        setLoading(false);

        const full = fullRes.status === 'fulfilled' ? fullRes.value : null;
        const shop = shopRes.status === 'fulfilled' ? shopRes.value : null;
        if (!shop && !(full && full.shopping && Array.isArray(full.shopping.results) && full.shopping.results.length)) {
          throw (shopRes.status === 'rejected' ? shopRes.reason : fullRes.reason);
        }

        if (full) {
          lastLimit = typeof full.limit === 'number' && full.limit > 0 ? full.limit : WEB_LIMIT;
          syncUrl(false);
          els.notice.innerHTML = spellNotice(full) + intelligenceStrip(full);
          const total = typeof full.total === 'number' ? full.total : null;
          const page = Math.floor((state.offset || 0) / lastLimit) + 1;
          els.pagination.hidden = false;
          els.prev.disabled = !state.offset;
          els.next.disabled = !full.has_more;
          els.pageInfo.textContent = total !== null
            ? `Page ${page} of ${Math.max(1, Math.ceil(total / lastLimit))}`
            : `Page ${page}`;
        }

        const hasStrip = Boolean(full && full.shopping && Array.isArray(full.shopping.results) && full.shopping.results.length);
        if (!shopRendered || hasStrip) {
          renderShopView(full && full.shopping, shop);
        }
        return;
      }

      // Progressive rendering: fast local lane first, full results replace it.
      searchFast(effectiveQ, 10, { signal })
        .then((fast) => {
          if (token !== runToken || fullDone) return;
          const fastResults = Array.isArray(fast.results) ? fast.results : [];
          if (fastResults.length) {
            els.results.innerHTML = fastResults.map((r) => resultCard(r, state.q)).join('');
            setStatus('Showing fast local results — loading full results…');
          }
        })
        .catch(() => { /* full search still in flight; ignore fast-lane failure */ });

      const full = await fullPromise;
      fullDone = true;
      if (token !== runToken) return;
      setLoading(false);

      lastLimit = typeof full.limit === 'number' && full.limit > 0 ? full.limit : WEB_LIMIT;
      if (full.snapshot_id) state.snapshotId = full.snapshot_id;
      syncUrl(false);

      els.notice.innerHTML = spellNotice(full) + intelligenceStrip(full);
      const total = typeof full.total === 'number' ? full.total : null;
      const page = Math.floor((state.offset || 0) / lastLimit) + 1;

      renderShoppingStrip(full.shopping);
      if (full.results && full.results.length) full.results.forEach(preconnectResult);
      els.results.innerHTML = (full.results && full.results.length)
        ? full.results.map((r) => resultCard(r, state.q)).join('')
        : emptyState(state.q, { hasActiveFilters: hasFilters(state), tab: state.tab });
      setStatus(total !== null ? `${total} results for “${state.q}” · page ${page}` : `Results for “${state.q}”`);
      if (hasFilters(state)) {
        setStatus(`${els.status.textContent} · filters applied${cleanSite(state.site) ? ` (site:${cleanSite(state.site)})` : ''}`);
      }

      els.pagination.hidden = false;
      els.prev.disabled = !state.offset;
      els.next.disabled = !full.has_more;
      els.pageInfo.textContent = total !== null
        ? `Page ${page} of ${Math.max(1, Math.ceil(total / lastLimit))}`
        : `Page ${page}`;
      return;
    }

    // Verticals: images / videos / news
    const data = await vertical(state.tab, effectiveQ, VERTICAL_LIMIT, { signal });
    if (token !== runToken) return;
    setLoading(false);
    const list = Array.isArray(data.results) ? data.results : [];
    const count = typeof data.count === 'number' ? data.count : list.length;
    const emptyOpts = { hasActiveFilters: hasFilters(state), tab: state.tab };
    if (state.tab === 'images') {
      els.results.innerHTML = '';
      els.cards.className = 'media-grid';
      els.cards.innerHTML = list.length ? list.map(imageCard).join('') : emptyState(state.q, emptyOpts);
    } else if (state.tab === 'videos') {
      els.results.innerHTML = list.length ? list.map((r) => videoCard(r, state.q)).join('') : emptyState(state.q, emptyOpts);
    } else {
      els.results.innerHTML = list.length ? list.map((r) => newsCard(r, state.q)).join('') : emptyState(state.q, emptyOpts);
    }
    setStatus(`${count} ${state.tab} results for “${state.q}”`);
  } catch (e) {
    failure(e, token);
  }
}

function selectTab(tab, { focus = false } = {}) {
  state.tab = TABS.includes(tab) ? tab : 'web';
  state.offset = 0;
  state.snapshotId = null;
  setTabUi(state.tab);
  syncUrl(true);
  if (focus) {
    const btn = els.tabs.find((b) => b.dataset.tab === state.tab);
    if (btn) btn.focus();
  }
  runSearch({ resetOffset: false });
}

// ---------- Events ----------
els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  state.q = els.q.value.trim();
  state.offset = 0;
  state.snapshotId = null;
  syncUrl(true);
  runSearch({ resetOffset: false });
});

els.filterForm.addEventListener('submit', (e) => {
  e.preventDefault();
  state.time = els.time.value || '';
  state.site = els.site.value.trim();
  state.fileType = els.fileType.value || '';
  state.offset = 0;
  state.snapshotId = null;
  syncUrl(true);
  runSearch({ resetOffset: false });
});

els.filterClear.addEventListener('click', () => {
  els.time.value = '';
  els.site.value = '';
  els.fileType.value = '';
  state.time = '';
  state.site = '';
  state.fileType = '';
  state.offset = 0;
  state.snapshotId = null;
  syncUrl(true);
  runSearch({ resetOffset: false });
});

for (const btn of els.tabs) {
  btn.addEventListener('click', () => selectTab(btn.dataset.tab));
}
document.getElementById('tabList').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  e.preventDefault();
  const idx = TABS.indexOf(state.tab);
  const dir = e.key === 'ArrowRight' ? 1 : -1;
  const next = TABS[(idx + dir + TABS.length) % TABS.length];
  selectTab(next, { focus: true });
});

els.prev.addEventListener('click', () => {
  state.offset = Math.max(0, state.offset - lastLimit);
  syncUrl(true);
  runSearch({ resetOffset: false });
  els.resultsRegion.scrollIntoView({ block: 'start' });
});
els.next.addEventListener('click', () => {
  state.offset += lastLimit;
  syncUrl(true);
  runSearch({ resetOffset: false });
  els.resultsRegion.scrollIntoView({ block: 'start' });
});

document.addEventListener('click', (e) => {
  const target = e.target;
  if (!(target instanceof Element)) return;

  if (els.searchWrap && !els.searchWrap.contains(target)) {
    closeDropdown();
  }

  if (target.id === 'retryBtn') {
    runSearch({ resetOffset: false });
    return;
  }

  const historyBtn = target.closest('[data-history-query]');
  if (historyBtn instanceof HTMLElement && historyBtn.dataset.historyQuery) {
    state.q = historyBtn.dataset.historyQuery;
    els.q.value = state.q;
    state.offset = 0;
    state.snapshotId = null;
    syncSearchInputUi();
    closeDropdown();
    syncUrl(true);
    runSearch({ resetOffset: false });
    return;
  }

  if (target.closest('[data-clear-history]')) {
    clearHistory();
    renderDropdown();
    els.q.focus();
    return;
  }

  const opBtn = target.closest('[data-insert-op]');
  if (opBtn instanceof HTMLElement && opBtn.dataset.insertOp) {
    const op = opBtn.dataset.insertOp;
    const cur = els.q.value;
    const sep = cur && !/\s$/.test(cur) ? ' ' : '';
    els.q.value = `${cur}${sep}${op}`;
    syncSearchInputUi();
    els.q.focus();
    renderDropdown();
    return;
  }

  const filterSiteBtn = target.closest('[data-filter-site]');
  if (filterSiteBtn instanceof HTMLElement && filterSiteBtn.dataset.filterSite) {
    state.site = filterSiteBtn.dataset.filterSite;
    state.offset = 0;
    state.snapshotId = null;
    syncControls();
    syncUrl(true);
    runSearch({ resetOffset: false });
    return;
  }

  const copyBtn = target.closest('[data-copy-url]');
  if (copyBtn instanceof HTMLElement && copyBtn.dataset.copyUrl) {
    const urlToCopy = copyBtn.dataset.copyUrl;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(urlToCopy).then(() => {
        copyBtn.textContent = 'Copied';
        setTimeout(() => { copyBtn.textContent = 'Copy link'; }, 1500);
      }).catch(() => {});
    }
    return;
  }

  const switchTabBtn = target.closest('[data-switch-tab]');
  if (switchTabBtn instanceof HTMLElement && switchTabBtn.dataset.switchTab) {
    selectTab(switchTabBtn.dataset.switchTab);
    return;
  }

  const exampleBtn = target.closest('.example-chip');
  if (exampleBtn instanceof HTMLElement && exampleBtn.dataset.query) {
    state.q = exampleBtn.dataset.query;
    els.q.value = state.q;
    state.offset = 0;
    state.snapshotId = null;
    syncSearchInputUi();
    syncUrl(true);
    runSearch({ resetOffset: false });
    return;
  }

  const clearChip = target.closest('[data-clear-filter]');
  if (clearChip instanceof HTMLElement) {
    const key = clearChip.dataset.clearFilter;
    if (key === 'all') {
      state.time = '';
      state.site = '';
      state.fileType = '';
    } else if (key === 'time') {
      state.time = '';
    } else if (key === 'site') {
      state.site = '';
    } else if (key === 'fileType') {
      state.fileType = '';
    }
    state.offset = 0;
    state.snapshotId = null;
    syncControls();
    syncUrl(true);
    runSearch({ resetOffset: false });
    return;
  }

  const lbAnchor = target.closest('a[data-lightbox-img]');
  if (
    lbAnchor instanceof HTMLAnchorElement
    && els.lightbox
    && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0
  ) {
    const imgSrc = lbAnchor.dataset.lightboxImg;
    if (imgSrc) {
      e.preventDefault();
      els.lightboxImg.src = imgSrc;
      els.lightboxImg.alt = lbAnchor.dataset.lightboxTitle || '';
      els.lightboxTitle.textContent = lbAnchor.dataset.lightboxTitle || '';
      els.lightboxSource.textContent = lbAnchor.dataset.lightboxSource || '';
      els.lightboxLink.href = lbAnchor.href;
      els.lightbox.showModal();
    }
  }
});

if (els.q) {
  els.q.addEventListener('input', () => {
    syncSearchInputUi();
    if (!els.searchDropdown.hidden) renderDropdown();
  });
  els.q.addEventListener('focus', () => {
    syncSearchInputUi();
    openDropdown();
  });
  els.q.addEventListener('blur', syncSearchInputUi);
  els.q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && !els.searchDropdown.hidden) {
      if (moveDropdownSelection(1)) e.preventDefault();
    } else if (e.key === 'ArrowUp' && !els.searchDropdown.hidden) {
      if (moveDropdownSelection(-1)) e.preventDefault();
    } else if (e.key === 'Enter' && dropdownIdx >= 0 && !els.searchDropdown.hidden) {
      const items = [...els.searchDropdown.querySelectorAll('.dropdown-item')];
      const activeItem = items[dropdownIdx];
      if (activeItem instanceof HTMLElement && activeItem.dataset.historyQuery) {
        e.preventDefault();
        activeItem.click();
      }
    } else if (e.key === 'Escape' && !els.searchDropdown.hidden) {
      e.preventDefault();
      e.stopPropagation();
      closeDropdown();
    }
  });
}

if (els.shortcutsBtn && els.shortcutsDialog) {
  els.shortcutsBtn.addEventListener('click', () => els.shortcutsDialog.showModal());
}
if (els.shortcutsClose && els.shortcutsDialog) {
  els.shortcutsClose.addEventListener('click', () => els.shortcutsDialog.close());
  els.shortcutsDialog.addEventListener('click', (e) => {
    if (e.target === els.shortcutsDialog) els.shortcutsDialog.close();
  });
}

if (els.backToTopBtn) {
  window.addEventListener('scroll', () => {
    els.backToTopBtn.hidden = window.scrollY < 480;
  }, { passive: true });
  els.backToTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

if (els.clearSearchBtn) {
  els.clearSearchBtn.addEventListener('click', () => {
    els.q.value = '';
    syncSearchInputUi();
    els.q.focus();
  });
}

if (els.themeToggleBtn) {
  els.themeToggleBtn.addEventListener('click', () => {
    const current = els.themeToggleBtn.dataset.themeMode || 'auto';
    const next = THEME_MODES[(THEME_MODES.indexOf(current) + 1) % THEME_MODES.length];
    applyTheme(next);
  });
}

window.addEventListener('intentforge:goals-changed', (e) => {
  const isOpen = Boolean(e && e.detail && e.detail.open);
  if (isOpen) {
    placeSearchForm(false);
  } else {
    placeSearchForm(!document.body.classList.contains('has-results'));
  }
});

// Graceful placeholder when third-party image/video thumbnails fail to load.
document.addEventListener('error', (e) => {
  const target = e.target;
  if (!(target instanceof HTMLImageElement)) return;
  const fallback = target.getAttribute('data-img-fallback');
  if (fallback === null) return;
  const wrap = target.parentElement;
  if (wrap) {
    wrap.classList.add('is-broken');
    wrap.setAttribute('data-fallback', fallback);
  }
}, true);

if (els.lightboxClose && els.lightbox) {
  els.lightboxClose.addEventListener('click', () => els.lightbox.close());
  els.lightbox.addEventListener('click', (e) => {
    if (e.target === els.lightbox) els.lightbox.close();
  });
}

document.addEventListener('keydown', (e) => {
  const active = document.activeElement;
  const inEditable = active && (
    active.tagName === 'INPUT'
    || active.tagName === 'TEXTAREA'
    || active.tagName === 'SELECT'
    || active.isContentEditable
  );

  if ((e.key === '/' && !inEditable) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
    e.preventDefault();
    els.q.focus();
    els.q.select();
    return;
  }

  if (e.key === '?' && !inEditable && !(els.lightbox && els.lightbox.open)) {
    if (els.shortcutsDialog && !els.shortcutsDialog.open) {
      e.preventDefault();
      els.shortcutsDialog.showModal();
    }
    return;
  }

  if (e.key === 'Escape') {
    if (els.shortcutsDialog && els.shortcutsDialog.open) {
      els.shortcutsDialog.close();
      return;
    }
    if (els.lightbox && els.lightbox.open) {
      els.lightbox.close();
      return;
    }
    if (selectedResultIdx >= 0) {
      clearResultSelection();
      return;
    }
    if (active === els.q && els.q.value) {
      els.q.value = '';
      syncSearchInputUi();
    }
    return;
  }

  if (inEditable || (els.lightbox && els.lightbox.open) || (els.shortcutsDialog && els.shortcutsDialog.open)) return;
  if (document.body.classList.contains('is-goals')) return;
  if (active && active.closest('#tabList')) return;

  if (e.key === 'j' || e.key === 'ArrowDown') {
    const cards = document.querySelectorAll('#results .result-card');
    if (cards.length) {
      e.preventDefault();
      moveResultSelection(1);
    }
  } else if (e.key === 'k' || e.key === 'ArrowUp') {
    const cards = document.querySelectorAll('#results .result-card');
    if (cards.length) {
      e.preventDefault();
      moveResultSelection(-1);
    }
  } else if (e.key === 'Enter' && selectedResultIdx >= 0) {
    const cards = document.querySelectorAll('#results .result-card');
    const card = cards[selectedResultIdx];
    const link = card && card.querySelector('.result-title a');
    if (link instanceof HTMLAnchorElement) {
      e.preventDefault();
      link.click();
    }
  }
});

window.addEventListener('popstate', () => {
  state = parseState(location.search);
  syncControls();
  runSearch({ resetOffset: false });
});

// ---------- Init ----------
initTheme();
els.apiEndpoint.textContent = `API: ${resolveApiBase()}`;
syncControls();
runSearch({ resetOffset: false });
import('./goals.js')
  .then(({ initGoals }) => initGoals())
  .catch((e) => console.error('Goals init failed', e));
