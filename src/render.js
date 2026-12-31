// Pure HTML builders for IntentForge results. Every interpolated value is
// escaped — titles/snippets come from third-party pages.

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

const MONOGRAM_HUES = [215, 160, 265, 25, 340, 190, 140, 290];

export function domainMonogram(domain) {
  if (!domain) return '';
  let hash = 0;
  for (let i = 0; i < domain.length; i += 1) {
    hash = (hash * 31 + domain.charCodeAt(i)) >>> 0;
  }
  const hue = MONOGRAM_HUES[hash % MONOGRAM_HUES.length];
  const letter = domain.charAt(0).toUpperCase();
  return `<span class="site-monogram" style="--mono-hue:${hue}" aria-hidden="true">${escapeHtml(letter)}</span>`;
}

export function urlBreadcrumb(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    const segments = u.pathname.split('/').filter(Boolean).slice(0, 3);
    if (!segments.length) return host;
    const path = segments.map((s) => decodeURIComponent(s)).join(' › ');
    const clipped = path.length > 48 ? `${path.slice(0, 47)}…` : path;
    return `${host} › ${clipped}`;
  } catch {
    return '';
  }
}

export function highlightTerms(text, query) {
  const raw = String(text ?? '');
  if (!raw) return '';
  if (!query || typeof query !== 'string') return escapeHtml(raw);
  const terms = [...new Set(
    query
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !/^(after|site|filetype|price|price_min|price_max|not|lang|intitle|inurl|intext|related):/i.test(t))
      .map((t) => t.replace(/^["']|["']$/g, ''))
      .filter((t) => t.length >= 2),
  )].slice(0, 8);
  if (!terms.length) return escapeHtml(raw);
  const escapedPatterns = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(${escapedPatterns.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  let out = '';
  let last = 0;
  for (const match of raw.matchAll(re)) {
    const idx = match.index ?? 0;
    if (idx > last) out += escapeHtml(raw.slice(last, idx));
    out += `<mark>${escapeHtml(match[0])}</mark>`;
    last = idx + match[0].length;
  }
  if (last < raw.length) out += escapeHtml(raw.slice(last));
  return out;
}

export function cleanSnippet(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return '';
  if (raw.includes('"@context"') || raw.includes('"@type"')) {
    const stripped = raw.replace(/\{[\s\S]*"@(?:context|type)"[\s\S]*?\}\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!stripped || stripped.startsWith('{') || stripped.includes('"@')) return '';
    return stripped;
  }
  return raw;
}

function userLocale() {
  if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages) && navigator.languages[0]) return navigator.languages[0];
    if (navigator.language) return navigator.language;
  }
  return 'en-IN';
}

export function formatDate(value) {
  if (value === null || value === undefined || value === '') return '';
  const d = typeof value === 'number'
    ? new Date(value < 1e12 ? value * 1000 : value) // unix seconds or ms
    : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(userLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatPrice(price, currency) {
  const cleaned = typeof price === 'number' ? price : String(price ?? '').replace(/[^0-9.\-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return '';
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return '';
  const cur = (currency || '').trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(cur)) {
    try {
      return new Intl.NumberFormat(userLocale(), { style: 'currency', currency: cur, maximumFractionDigits: 2 }).format(n);
    } catch {
      /* fall through */
    }
  }
  return `${cur ? `${cur} ` : ''}${n.toLocaleString(userLocale())}`;
}

const SOURCE_LABELS = {
  local: 'Local index',
  bing: 'Bing',
  brave: 'Brave',
  duckduckgo: 'DuckDuckGo',
  google: 'Google',
  searxng: 'SearXNG',
  tor: 'Tor',
  vpn: 'VPN',
};

export function sourceBadges(sources) {
  if (!Array.isArray(sources) || sources.length === 0) return '';
  const chips = sources
    .filter(Boolean)
    .map((s) => {
      const key = String(s).toLowerCase();
      const viaTor = key.endsWith('-onion');
      const base = viaTor ? key.slice(0, -'-onion'.length) : key;
      const label = (SOURCE_LABELS[base] || String(base).replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))
        + (viaTor ? ' (Tor)' : '');
      return `<span class="badge badge-source">${escapeHtml(label)}</span>`;
    })
    .join('');
  return chips ? `<span class="badges" aria-label="Sources">${chips}</span>` : '';
}

export function safeUrl(url) {
  const s = String(url || '');
  return /^https?:\/\//i.test(s) ? s : '';
}

/**
 * Click target for a result. Affiliate/tracked links take precedence when the
 * gateway supplies one, so the browser never sends the raw merchant URL and
 * the click is attributable. Falls back to the clean result URL.
 */
/**
 * Preconnect to a result's destination so the click doesn't pay for DNS/TCP/TLS.
 * De-duplicated per page and deliberately limited to https http(s) origins —
 * no javascript:, data:, or other schemes. Safe to call repeatedly; the host
 * map keeps it to one <link> per origin.
 */
const preconnectedOrigins = new Set();

export function preconnectTo(url) {
  if (typeof document === 'undefined') return;
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    return;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
  const origin = parsed.origin;
  if (preconnectedOrigins.has(origin)) return;
  preconnectedOrigins.add(origin);

  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = origin;
  // No crossorigin: clicking an <a href> is a non-CORS top-level navigation,
  // which reuses the un-credentialed socket pool. crossorigin="anonymous" would
  // open a separate CORS pool the click would never reuse.
  document.head.appendChild(link);
}

/**
 * Wire hover/touch preconnect for rendered result links. Call once after the
 * first render. Delegated, so dynamically inserted cards work without rebinding.
 * Only https/http origins are preconnected; dedupe keeps the <head> small.
 */
export function preconnectResult(r) {
  if (!r || typeof r !== 'object') return;
  // Warm the redirector up front, since every affiliate click goes through it.
  if (r.affiliate && typeof r.affiliate === 'object') preconnectTo(r.affiliate.url);
  // And the merchant, in case the click goes direct or the affiliate link 404s.
  preconnectTo(r.url);
}

export function initResultLinkPreconnect() {
  if (typeof document === 'undefined') return;
  const wire = (e) => {
    const el = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!el) return;
    preconnectTo(el.getAttribute('href'));
    const merchantUrl = el.getAttribute('data-merchant-url');
    if (merchantUrl) preconnectTo(merchantUrl);
  };
  document.addEventListener('mouseover', wire, true);
  document.addEventListener('touchstart', wire, { passive: true, capture: true });
}

export function resultTarget(r) {
  if (!r || typeof r !== 'object') return '';
  const tracked = r.affiliate && typeof r.affiliate === 'object' ? r.affiliate.url : '';
  return safeUrl(tracked) || safeUrl(r.url);
}

/**
 * Display/identity origin for a result. Always the merchant (r.url), never the
 * redirector: showing the affiliate domain as the site would misrepresent where
 * the user is going. Falls back to the resolved link only if no clean URL.
 */
export function resultOrigin(r) {
  if (!r || typeof r !== 'object') return '';
  return safeUrl(r.url) || resultTarget(r);
}

/** True when the result carries a disclosed affiliate/tracked link. */
export function hasAffiliate(r) {
  if (!r || typeof r !== 'object' || !r.affiliate || typeof r.affiliate !== 'object') return false;
  return !!(r.affiliate.url || r.affiliate.disclosed);
}

export function resultCard(r, query = '') {
  const url = resultTarget(r);
  const domain = domainOf(resultOrigin(r));
  const title = escapeHtml(r.title || domain || url);
  const breadcrumb = urlBreadcrumb(resultOrigin(r)) || domain;
  const date = formatDate(r.published_date || r.published_at);
  const snippetHtml = highlightTerms(cleanSnippet(r.content || r.description || ''), query);
  const affiliate = hasAffiliate(r)
    ? `<p class="aff-disclosure">Affiliate link${r.affiliate.network ? ` via ${escapeHtml(r.affiliate.network)}` : ''} — we may earn a commission if you buy. Ranking is never influenced by it.</p>`
    : '';
  const meta = [
    breadcrumb ? `<span class="result-domain">${escapeHtml(breadcrumb)}</span>` : '',
    date ? `<span class="result-date">${escapeHtml(date)}</span>` : '',
  ].filter(Boolean).join('');
  const actions = [
    domain ? `<button type="button" class="result-action-btn" data-filter-site="${escapeHtml(domain)}" title="Filter results to ${escapeHtml(domain)}">Only ${escapeHtml(domain)}</button>` : '',
    url ? `<button type="button" class="result-action-btn" data-copy-url="${escapeHtml(url)}" title="Copy result URL">Copy link</button>` : '',
  ].filter(Boolean).join('');
  preconnectResult(r);
  const merchantUrl = safeUrl(r.url);
  return `<article class="result-card" tabindex="-1">
    <p class="result-meta result-source-row">${domainMonogram(domain)}${meta} ${sourceBadges(r.sources)}</p>
    ${actions ? `<div class="result-actions">${actions}</div>` : ''}
    <h3 class="result-title"><a href="${escapeHtml(url)}"${merchantUrl && merchantUrl !== url ? ` data-merchant-url="${escapeHtml(merchantUrl)}"` : ''} target="_blank" rel="noopener noreferrer">${title}</a></h3>
    ${snippetHtml ? `<p class="result-snippet">${snippetHtml}</p>` : ''}
    ${affiliate}
  </article>`;
}

function constraintText(c) {
  if (typeof c === 'string') return c;
  if (c && typeof c === 'object') {
    return Object.values(c).filter((v) => typeof v === 'string' || typeof v === 'number').join(' ').trim();
  }
  return '';
}

export function spellNotice(data) {
  const corrected = data && data.spell_corrected_query;
  if (!corrected || corrected === data.query) return '';
  return `<p class="notice notice-spell" role="status">Showing results for <strong>${escapeHtml(corrected)}</strong></p>`;
}

export function intelligenceStrip(data) {
  if (!data || typeof data !== 'object') return '';
  const items = [];
  const intent = data.intent || data.category;
  if (intent) {
    const conf = typeof data.confidence === 'number' ? ` (${Math.round(data.confidence * 100)}%)` : '';
    items.push(`<span>Intent: <strong>${escapeHtml(String(intent))}</strong>${escapeHtml(conf)}</span>`);
  }
  const applied = (Array.isArray(data.applied_constraints) ? data.applied_constraints : [])
    .map(constraintText).filter(Boolean);
  if (applied.length) items.push(`<span>Filters applied: ${applied.map(escapeHtml).join(', ')}</span>`);
  const ignored = (Array.isArray(data.ignored_constraints) ? data.ignored_constraints : [])
    .map(constraintText).filter(Boolean);
  if (ignored.length) {
    items.push(`<span class="strip-warn">Not applied: ${ignored.map(escapeHtml).join(', ')} (kept results anyway rather than showing nothing)</span>`);
  }
  // Recall-gap terms can include our own injected filter operators
  // (after:/site:/filetype:) — those are not user terms, never show them.
  const gapTerms = (Array.isArray(data.recall_gap_terms) ? data.recall_gap_terms : [])
    .filter((t) => typeof t === 'string' && !/^(after|site|filetype|price|price_min|price_max|not|lang|intitle|inurl|intext|related):/.test(t));
  if (gapTerms.length) {
    items.push(`<span>Our index has no results mentioning: ${gapTerms.map(escapeHtml).join(', ')}</span>`);
  }
  if (!items.length) return '';
  return `<div class="intelligence-strip" aria-label="How results were matched">${items.join('<span aria-hidden="true"> · </span>')}</div>`;
}

function provenanceLine(r) {
  const prov = r.commerce_provenance || {};
  const src = prov.source || (r.commerce && r.commerce.source);
  if (prov.observed_at) {
    return `Price seen on the merchant page · ${escapeHtml(formatDate(prov.observed_at))}`;
  }
  if (src === 'snippet_extracted') return 'Price from search snippet — verify on the merchant site';
  return 'Observation time unknown — verify price on the merchant site';
}

function hasShoppingPrice(r) {
  if (!r || typeof r !== 'object') return false;
  const data = (r.commerce && r.commerce.data) || {};
  const price = data.price ?? r.price ?? null;
  const currency = data.currency ?? r.currency ?? null;
  return Boolean(formatPrice(price, currency));
}

export function mergeShoppingResults(stripResults, endpointResults) {
  const seen = new Set();
  const merged = [];
  for (const list of [stripResults, endpointResults]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const key = resultOrigin(item) || resultTarget(item);
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      merged.push(item);
    }
  }
  return merged.sort((a, b) => Number(hasShoppingPrice(b)) - Number(hasShoppingPrice(a)));
}

export function shoppingCard(r) {
  // /shopping returns unpriced merchant/web pages with commerce: null (e.g. ajio.com
  // blocks HTML scraping), so fall back to the top-level price/currency the gateway
  // also emits, then to a plain web-style card rather than a blank price.
  const data = (r.commerce && r.commerce.data) || {};
  const price = data.price ?? r.price ?? null;
  const currency = data.currency ?? r.currency ?? null;
  const url = resultTarget(r);
  const name = escapeHtml(data.name || r.title || domainOf(url));
  const priceText = formatPrice(price, currency);
  const img = safeUrl(data.image)
    ? `<img class="shop-img" src="${escapeHtml(data.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
    : `<span class="shop-img shop-img-empty" aria-hidden="true">${escapeHtml((domainOf(url) || '?').charAt(0).toUpperCase())}</span>`;
  const metaBits = [
    data.merchant ? escapeHtml(data.merchant) : domainOf(resultOrigin(r)),
    data.availability ? escapeHtml(data.availability) : '',
  ].filter(Boolean).join(' · ');
  const affiliate = hasAffiliate(r)
    ? `<p class="aff-disclosure">Affiliate link${r.affiliate.network ? ` via ${escapeHtml(r.affiliate.network)}` : ''} — we may earn a commission if you buy. Ranking is never influenced by it.</p>`
    : '';
  preconnectResult(r);
  const merchantUrl = safeUrl(r.url);
  return `<article class="shop-card">
    <a class="shop-main" href="${escapeHtml(url)}"${merchantUrl && merchantUrl !== url ? ` data-merchant-url="${escapeHtml(merchantUrl)}"` : ''} target="_blank" rel="noopener noreferrer sponsored">
      ${img}
      <span class="shop-body">
        <span class="shop-name">${name}</span>
        <span class="shop-meta">${escapeHtml(metaBits)}</span>
        ${priceText ? `<span class="shop-price">${escapeHtml(priceText)}</span>` : ''}
      </span>
    </a>
    <p class="shop-prov">${escapeHtml(provenanceLine(r))}</p>
    ${affiliate}
  </article>`;
}

export function offerComparisons(comps) {
  if (!Array.isArray(comps) || comps.length === 0) return '';
  const sections = [];
  for (const comp of comps) {
    const offers = Array.isArray(comp.offers) ? comp.offers : [];
    // Defensive client-side re-grouping: never sort across currencies,
    // even if a server build predates the currency-grouping fix.
    const byCurrency = new Map();
    for (const o of offers) {
      const cur = (o.currency || '').trim().toUpperCase();
      if (!byCurrency.has(cur)) byCurrency.set(cur, []);
      byCurrency.get(cur).push(o);
    }
    for (const [cur, group] of byCurrency) {
      if (group.length < 2) continue;
      const sorted = [...group].sort((a, b) => {
        const pa = typeof a.price === 'number' ? a.price : Infinity;
        const pb = typeof b.price === 'number' ? b.price : Infinity;
        return pa - pb;
      });
      const times = new Set(sorted.map((o) => o.observed_at).filter((v) => v !== undefined));
      const mixed = comp.mixed_observation_times || times.size > 1;
      const rows = sorted.map((o) => {
        const when = o.observed_at ? formatDate(o.observed_at) : 'unknown time';
        return `<li><span class="cmp-merchant">${escapeHtml(o.merchant || domainOf(o.url))}</span>
          <span class="cmp-price">${escapeHtml(formatPrice(o.price, o.currency || cur))}</span>
          <span class="cmp-when">seen ${escapeHtml(when)}</span></li>`;
      }).join('');
      sections.push(`<section class="comparisons">
        <h3>Compare prices${comp.product_id ? ` — ${escapeHtml(comp.product_id)}` : ''}${cur ? ` (${escapeHtml(cur)})` : ''}</h3>
        <ul>${rows}</ul>
        ${mixed ? '<p class="cmp-warn">These prices were observed at different times — the spread may not be simultaneous.</p>' : ''}
      </section>`);
    }
  }
  return sections.join('');
}

export function imageCard(r) {
  const url = resultTarget(r);
  const img = safeUrl(r.thumbnail_url || r.image_url);
  const domain = domainOf(resultOrigin(r));
  const title = r.title || domain;
  const disclosure = hasAffiliate(r) ? '<p class="aff-disclosure">Affiliate link — we may earn a commission if you buy.</p>' : '';
  const letter = escapeHtml((domain || title || '?').charAt(0).toUpperCase());
  const thumb = img
    ? `<span class="media-thumb-wrap"><img src="${escapeHtml(img)}" alt="${escapeHtml(r.title || '')}" loading="lazy" referrerpolicy="no-referrer" data-img-fallback="${letter}" /></span>`
    : `<span class="media-thumb-wrap media-thumb-fallback" aria-hidden="true">${letter}</span>`;
  return `<figure class="media-card">
    <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" data-lightbox-img="${escapeHtml(img)}" data-lightbox-title="${escapeHtml(title)}" data-lightbox-source="${escapeHtml(domain)}${r.source ? ` · ${escapeHtml(r.source)}` : ''}">
      ${thumb}
      <figcaption><span class="media-title">${escapeHtml(title)}</span>
      <span class="media-meta">${escapeHtml(domain)}${r.source ? ` · ${escapeHtml(r.source)}` : ''}</span></figcaption>
    </a>
    ${disclosure}
  </figure>`;
}

export function videoCard(r, query = '') {
  const url = resultTarget(r);
  const img = safeUrl(r.thumbnail || r.thumbnail_url);
  const domain = domainOf(resultOrigin(r));
  const disclosure = hasAffiliate(r) ? '<p class="aff-disclosure">Affiliate link — we may earn a commission if you buy.</p>' : '';
  const snippetHtml = highlightTerms(cleanSnippet(r.description || ''), query);
  const thumb = img
    ? `<a class="video-thumb" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(img)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-img-fallback="▶" /></a>`
    : `<a class="video-thumb video-thumb-fallback" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="Open video"><span aria-hidden="true">▶</span></a>`;
  return `<article class="result-card video-card" tabindex="-1">
    ${thumb}
    <div>
      <p class="result-meta result-source-row">${domainMonogram(domain)}<span class="result-domain">${escapeHtml(domain)}</span>${r.source ? ` <span class="badge badge-source">${escapeHtml(r.source)}</span>` : ''}</p>
      <h3 class="result-title"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title || domain)}</a></h3>
      ${snippetHtml ? `<p class="result-snippet">${snippetHtml}</p>` : ''}
      ${disclosure}
    </div>
  </article>`;
}

export function newsCard(r, query = '') {
  const url = resultTarget(r);
  const domain = domainOf(resultOrigin(r));
  const disclosure = hasAffiliate(r) ? '<p class="aff-disclosure">Affiliate link — we may earn a commission if you buy.</p>' : '';
  const date = formatDate(r.published_at || r.published_date);
  const snippetHtml = highlightTerms(cleanSnippet(r.description || ''), query);
  return `<article class="result-card" tabindex="-1">
    <p class="result-meta result-source-row">${domainMonogram(domain)}${domain ? `<span class="result-domain">${escapeHtml(domain)}</span>` : ''}${date ? `<span class="result-date">${escapeHtml(date)}</span>` : ''}${r.source ? ` <span class="badge badge-source">${escapeHtml(r.source)}</span>` : ''}</p>
    <h3 class="result-title"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title || domain)}</a></h3>
    ${snippetHtml ? `<p class="result-snippet">${snippetHtml}</p>` : ''}
    ${disclosure}
  </article>`;
}

const TIME_LABELS = {
  day: 'Past 24h',
  week: 'Past week',
  month: 'Past month',
  year: 'Past year',
};

export function activeFilterChips(state) {
  const chips = [];
  if (state.time && TIME_LABELS[state.time]) {
    chips.push({ key: 'time', label: `Time: ${TIME_LABELS[state.time]}` });
  }
  if (state.site) {
    chips.push({ key: 'site', label: `Site: ${state.site}` });
  }
  if (state.fileType) {
    chips.push({ key: 'fileType', label: `Type: ${state.fileType.toUpperCase()}` });
  }
  if (!chips.length) return '';
  const buttons = chips
    .map((c) => `<button type="button" class="filter-chip" data-clear-filter="${escapeHtml(c.key)}" aria-label="Remove ${escapeHtml(c.label)}">${escapeHtml(c.label)} <span aria-hidden="true">&times;</span></button>`)
    .join('');
  const clearAll = chips.length > 1
    ? '<button type="button" class="filter-chip filter-chip-clear" data-clear-filter="all">Clear all</button>'
    : '';
  return `${buttons}${clearAll}`;
}

export function skeletonCards(n = 5) {
  return Array.from({ length: n }, () =>
    '<div class="result-card skeleton" aria-hidden="true"><div class="sk-meta-row"><span class="sk sk-avatar"></span><span class="sk sk-domain"></span></div><span class="sk sk-title"></span><span class="sk sk-line"></span><span class="sk sk-line short"></span></div>',
  ).join('');
}

export function skeletonImageGrid(n = 10) {
  return Array.from({ length: n }, () =>
    '<div class="media-card skeleton-media" aria-hidden="true"><span class="sk sk-thumb"></span><span class="sk sk-line"></span><span class="sk sk-line short"></span></div>',
  ).join('');
}

export function errorState(message) {
  return `<div class="state-card state-error" role="alert">
    <h2>Something went wrong</h2>
    <p>${escapeHtml(message)}</p>
    <button type="button" class="retry-btn" id="retryBtn">Try again</button>
  </div>`;
}

export function emptyState(q, { hasActiveFilters = false, tab = 'web' } = {}) {
  const actions = [];
  if (hasActiveFilters) {
    actions.push('<button type="button" class="btn-primary" data-clear-filter="all">Clear active filters</button>');
  }
  if (tab && tab !== 'web') {
    actions.push('<button type="button" class="btn-ghost" data-switch-tab="web">Search Web instead</button>');
  }
  return `<div class="state-card">
    <h2>No results</h2>
    <p>Nothing in the index matched <strong>${escapeHtml(q)}</strong>.</p>
    <ul>
      <li>Check the spelling, or try fewer words.</li>
      <li>Remove filters (time, site, or file type) — they can narrow results to zero.</li>
      <li>Try a broader term, or use operators like <code>site:</code> directly in the search box.</li>
    </ul>
    ${actions.length ? `<div class="state-actions">${actions.join('')}</div>` : ''}
  </div>`;
}

const QUICK_OPERATORS = [
  { op: 'site:', label: 'site:', hint: 'Limit to domain' },
  { op: 'filetype:pdf', label: 'filetype:pdf', hint: 'PDF files' },
  { op: 'after:2026-01-01', label: 'after:', hint: 'Since date' },
  { op: 'price:<', label: 'price:<', hint: 'Max price' },
  { op: 'NOT:', label: 'NOT:', hint: 'Exclude term' },
];

export function searchDropdownContent(history = [], currentQuery = '') {
  const needle = String(currentQuery || '').trim().toLowerCase();
  const filtered = needle
    ? history.filter((item) => item.toLowerCase().includes(needle) && item.toLowerCase() !== needle)
    : history;
  const recentItems = filtered.slice(0, 6);

  const historySection = recentItems.length
    ? `<div class="dropdown-section">
        <div class="dropdown-head">
          <span>Recent on this device</span>
          <button type="button" class="dropdown-clear" data-clear-history>Clear</button>
        </div>
        <div class="dropdown-list" role="listbox" aria-label="Recent searches">
          ${recentItems.map((item, idx) => `<button type="button" id="dropdown-opt-${idx}" class="dropdown-item" role="option" aria-selected="false" data-history-query="${escapeHtml(item)}"><span class="dropdown-icon" aria-hidden="true">↺</span><span class="dropdown-text">${escapeHtml(item)}</span></button>`).join('')}
        </div>
      </div>`
    : '';

  const opsSection = `<div class="dropdown-section dropdown-ops-section">
    <div class="dropdown-head"><span>Search operators</span></div>
    <div class="dropdown-ops">
      ${QUICK_OPERATORS.map((o) => `<button type="button" class="op-chip" data-insert-op="${escapeHtml(o.op)}" title="${escapeHtml(o.hint)}"><code>${escapeHtml(o.label)}</code></button>`).join('')}
    </div>
  </div>`;

  return `${historySection}${opsSection}`;
}
