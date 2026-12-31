import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  parseState, toSearchParams, cleanSite, buildEffectiveQuery, hasFilters, defaultState,
} from '../src/state.js';
import {
  escapeHtml, domainOf, formatPrice, resultCard, shoppingCard, mergeShoppingResults, resultTarget,
  offerComparisons, intelligenceStrip, spellNotice,
  imageCard, videoCard, newsCard,
  highlightTerms, cleanSnippet, domainMonogram, urlBreadcrumb, activeFilterChips,
  emptyState, skeletonImageGrid, searchDropdownContent,
  initResultLinkPreconnect, preconnectTo, preconnectResult,
  resultOrigin, hasAffiliate,
} from '../src/render.js';

const TODAY = new Date(Date.UTC(2026, 11, 8)); // 2026-12-08

test('parseState defaults and validates', () => {
  assert.deepEqual(parseState(''), defaultState());
  const s = parseState('?q=nebula&tab=images&offset=24&snapshot_id=abc&time=week&site=example.com&filetype=pdf');
  assert.equal(s.q, 'nebula');
  assert.equal(s.tab, 'images');
  assert.equal(s.offset, 24);
  assert.equal(s.snapshotId, 'abc');
  assert.equal(s.time, 'week');
  assert.equal(s.fileType, 'pdf');
  assert.equal(parseState('?tab=bogus').tab, 'web');
  assert.equal(parseState('?offset=-5').offset, 0);
  assert.equal(parseState('?offset=abc').offset, 0);
  assert.equal(parseState('?time=century').time, '');
  assert.equal(parseState('?filetype=exe').fileType, '');
});

test('toSearchParams omits defaults and round-trips', () => {
  assert.equal(toSearchParams(defaultState()).toString(), '');
  const s = { q: 'a b', tab: 'news', offset: 48, snapshotId: 'x1', time: 'month', site: 'example.com', fileType: 'pdf' };
  const back = parseState(`?${toSearchParams(s)}`);
  assert.deepEqual(back, s);
});

test('cleanSite normalizes and rejects junk', () => {
  assert.equal(cleanSite('https://www.Example.com/path?q=1'), 'example.com');
  assert.equal(cleanSite('  example.com  '), 'example.com');
  assert.equal(cleanSite('localhost'), '');
  assert.equal(cleanSite('not a site'), '');
  assert.equal(cleanSite(''), '');
});

test('buildEffectiveQuery injects operators', () => {
  assert.equal(buildEffectiveQuery({ q: 'nebula photos' }, TODAY), 'nebula photos');
  assert.equal(
    buildEffectiveQuery({ q: 'nebula', site: 'https://nasa.gov/science', fileType: 'pdf' }, TODAY),
    'nebula site:nasa.gov filetype:pdf',
  );
  assert.equal(
    buildEffectiveQuery({ q: 'news', time: 'week' }, TODAY),
    'news after:2026-12-01',
  );
  assert.equal(
    buildEffectiveQuery({ q: 'news', time: 'day' }, TODAY),
    'news after:2026-12-07',
  );
  assert.equal(hasFilters({ time: 'week' }), true);
  assert.equal(hasFilters({ q: 'x' }), false);
});

test('escapeHtml neutralizes markup', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml("a & b's"), 'a &amp; b&#39;s');
});

test('domainOf and formatPrice', () => {
  assert.equal(domainOf('https://www.example.com/a?b=1'), 'example.com');
  assert.equal(domainOf('not a url'), '');
  assert.match(formatPrice(15000, 'INR'), /₹|INR/);
  assert.match(formatPrice(19.99, 'USD'), /\$/);
  assert.equal(formatPrice('free', 'USD'), '');
});

test('resultCard escapes title/content and shows source badges', () => {
  const html = resultCard({
    title: '<b>Evil</b> nebula',
    url: 'https://example.com/nebula',
    content: 'A <script>cloud</script> of gas',
    sources: ['local', 'bing'],
    published_date: '2026-12-01T00:00:00Z',
  });
  assert.ok(!html.includes('<b>Evil</b>'));
  assert.ok(!html.includes('<script>'));
  assert.match(html, /Local index/);
  assert.match(html, /Bing/);
  assert.match(html, /example\.com/);
  assert.match(html, /target="_blank"/);
});

test('shoppingCard discloses affiliate only when present, with provenance', () => {
  const base = {
    title: 'iPhone 15 Pro',
    url: 'https://shop.example/p1',
    commerce: { source: 'json-ld', data: { name: 'iPhone 15 Pro 128GB', price: 99900, currency: 'INR', merchant: 'ExampleStore', availability: 'InStock' } },
    commerce_provenance: { observed_at: 1765000000, source: 'fetched' },
  };
  const plain = shoppingCard(base);
  assert.ok(!plain.includes('Affiliate link'));
  assert.match(plain, /ExampleStore/);
  assert.match(plain, /Price seen on the merchant page/);

  const aff = shoppingCard({ ...base, affiliate: { url: 'https://aff.example/go?u=p1', disclosed: true } });
  assert.match(aff, /Affiliate link/);
  assert.match(aff, /aff\.example\/go/);

  const snippet = shoppingCard({
    ...base, affiliate: null,
    commerce: { source: 'snippet_extracted', data: { price: 10, currency: 'USD', name: 'X' } },
    commerce_provenance: { observed_at: null, source: 'snippet_extracted' },
  });
  assert.match(snippet, /Price from search snippet/);
});

test('offerComparisons never mixes currencies', () => {
  const comps = [{
    product_id: 'GTIN1',
    mixed_observation_times: false,
    offers: [
      { merchant: 'A', price: 20000, currency: 'INR', observed_at: 100 },
      { merchant: 'B', price: 198, currency: 'USD', observed_at: 100 },
      { merchant: 'C', price: 15000, currency: 'INR', observed_at: 100 },
    ],
  }];
  const html = offerComparisons(comps);
  assert.match(html, /Compare prices/);
  assert.match(html, /A/);
  assert.match(html, /C/);
  assert.ok(!html.includes('B'), 'single USD offer must not appear in a mixed listing');
});

test('spellNotice and intelligenceStrip communicate honestly', () => {
  assert.equal(spellNotice({ query: 'receive', spell_corrected_query: 'receive' }), '');
  assert.match(spellNotice({ query: 'recieve', spell_corrected_query: 'receive' }), /Showing results for/);
  const strip = intelligenceStrip({
    intent: 'informational', confidence: 0.87,
    applied_constraints: ['site:example.com'],
    ignored_constraints: ['after:2026-01-01'],
    recall_gap_terms: ['unobtainium'],
  });
  assert.match(strip, /Intent:/);
  assert.match(strip, /87%/);
  assert.match(strip, /Filters applied/);
  assert.match(strip, /Not applied/);
  assert.match(strip, /no results mentioning/);
  assert.equal(intelligenceStrip({}), '');
});

test('highlightTerms highlights query words while escaping HTML', () => {
  const html = highlightTerms('A <script>nebula</script> of ionized gas', 'nebula site:nasa.gov');
  assert.ok(!html.includes('<script>'));
  assert.match(html, /<mark>nebula<\/mark>/);
  assert.ok(!html.includes('<mark>site:nasa.gov</mark>'));
  assert.equal(highlightTerms('Plain text', ''), 'Plain text');
});

test('domainMonogram and urlBreadcrumb format safely', () => {
  const mono = domainMonogram('example.com');
  assert.match(mono, /site-monogram/);
  assert.match(mono, />E</);
  assert.equal(domainMonogram(''), '');
  assert.equal(urlBreadcrumb('https://www.nasa.gov/mission/webb/images'), 'nasa.gov › mission › webb › images');
  assert.equal(urlBreadcrumb('https://example.com'), 'example.com');
});

test('activeFilterChips renders removable chips and clear-all when multiple', () => {
  assert.equal(activeFilterChips({ time: '', site: '', fileType: '' }), '');
  const one = activeFilterChips({ time: 'week', site: '', fileType: '' });
  assert.match(one, /Time: Past week/);
  assert.ok(!one.includes('Clear all'));
  const many = activeFilterChips({ time: 'week', site: 'nasa.gov', fileType: 'pdf' });
  assert.match(many, /Site: nasa\.gov/);
  assert.match(many, /Type: PDF/);
  assert.match(many, /Clear all/);
});

test('resultCard includes quick site filter and copy link actions', () => {
  const html = resultCard({
    title: 'Docs',
    url: 'https://docs.example.com/guide',
    content: 'Guide text',
  });
  assert.match(html, /data-filter-site="docs\.example\.com"/);
  assert.match(html, /data-copy-url="https:\/\/docs\.example\.com\/guide"/);
});

test('emptyState renders contextual recovery actions', () => {
  const plain = emptyState('xyz');
  assert.ok(!plain.includes('Clear active filters'));
  assert.ok(!plain.includes('Search Web instead'));

  const filtered = emptyState('xyz', { hasActiveFilters: true, tab: 'images' });
  assert.match(filtered, /data-clear-filter="all"/);
  assert.match(filtered, /data-switch-tab="web"/);
});

test('searchDropdownContent filters history, escapes HTML, and renders operators', () => {
  const html = searchDropdownContent(['<script>xss</script>', 'rust async', 'python typing'], 'rust');
  assert.ok(!html.includes('<script>'));
  assert.match(html, /data-history-query="rust async"/);
  assert.ok(!html.includes('python typing'));
  assert.match(html, /data-insert-op="site:"/);
  assert.match(html, /data-insert-op="filetype:pdf"/);
});

test('highlightTerms respects word boundaries and cleanSnippet drops JSON-LD', () => {
  const html = highlightTerms('Learn async and asynchronous Rust', 'async');
  assert.match(html, /<mark>async<\/mark>/);
  assert.match(html, /asynchronous/);
  assert.ok(!html.includes('<mark>async</mark>hronous'));

  assert.equal(cleanSnippet('{"@context":"https://schema.org","@type":"BlogPosting"}'), '');
  assert.equal(cleanSnippet('{"@context":"https://schema.org","@type":"Article"} Real summary'), 'Real summary');
  assert.equal(cleanSnippet('Normal plain snippet'), 'Normal plain snippet');
});

test('skeletonImageGrid renders requested number of skeleton tiles', () => {
  const html = skeletonImageGrid(4);
  assert.equal((html.match(/skeleton-media/g) || []).length, 4);
});

test('static seo assets ship with the build and are not blocked', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

  const html = read('index.html');
  // OG + Twitter cards present and point at the canonical origin.
  assert.match(html, /property="og:title"/);
  assert.match(html, /name="twitter:card"/);
  assert.match(html, /rel="canonical" href="https:\/\/search\.oxiverse\.com\/"/);
  // No analytics tags anywhere in the head — the site makes that claim.
  assert.ok(!/googletagmanager|gtag\(|facebook\.net|sendBeacon/i.test(html));
  // Search engines can find the OpenSearch descriptor.
  assert.match(html, /rel="search"[^>]*opensearch\.xml/);

  const robots = read('public/robots.txt');
  assert.match(robots, /Sitemap: https:\/\/search\.oxiverse\.com\/sitemap\.xml/);
  assert.ok(!/Disallow:\s*\/$/m.test(robots), 'robots.txt must not disallow the whole site');

  const sitemap = read('public/sitemap.xml');
  assert.match(sitemap, /<loc>https:\/\/search\.oxiverse\.com\/<\/loc>/);

  const osd = read('public/opensearch.xml');
  assert.match(osd, /OpenSearchDescription/);
  assert.match(osd, /template="https:\/\/search\.oxiverse\.com\/\?q=\{searchTerms\}/);
});

test('footer carries working policy links (verified on oxiverse.com)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /class="footer-links"/);
  // Every footer target is a live page on oxiverse.com.
  for (const href of ['/privacy', '/terms', '/faq', '/about', '/contact', '/license']) {
    assert.ok(html.includes(`https://oxiverse.com${href}`), `missing footer link ${href}`);
  }
  assert.ok(html.includes('https://docs.oxiverse.com'));
  assert.ok(html.includes('by Oxiverse Systems LLP'));
});
test('resultCard links the tracked affiliate URL but shows the clean merchant domain', () => {
  const html = resultCard({
    title: 'Widget',
    url: 'https://merchant.example/clean/product',
    affiliate: { url: 'https://track.example/click?u=abc123', network: 'vCommission', disclosed: true },
  });
  assert.ok(html.includes('href="https://track.example/click?u=abc123"'), 'must use affiliate URL as href');
  assert.ok(html.includes('merchant.example'), 'must show merchant domain');
  assert.ok(!/result-domain">track\.example/.test(html), 'must not show redirector as the site');
  assert.ok(html.includes('aff-disclosure'), 'must include disclosure');
  assert.ok(html.includes('vCommission'), 'must name the affiliate network');
});

test('resultCard disclosure is omitted when there is no affiliate link', () => {
  const plain = resultCard({ title: 'Widget', url: 'https://merchant.example/clean/product' });
  assert.ok(plain.includes('href="https://merchant.example/clean/product"'));
  assert.ok(!plain.includes('aff-disclosure'), 'no disclosure for organic results');
});

test('vertical cards show the merchant domain and disclose when affiliate present', () => {
  const r = {
    title: 'Item',
    url: 'https://merchant.example/v/1',
    affiliate: { url: 'https://track.example/v?u=1', network: 'Cuelinks', disclosed: true },
  };
  for (const fn of [imageCard, videoCard, newsCard]) {
    const h = fn(r);
    assert.ok(h.includes('href="https://track.example/v?u=1"'), `${fn.name} must use affiliate href`);
    assert.ok(/merchant\.example/.test(h), `${fn.name} must show merchant domain`);
    assert.ok(/aff-disclosure/.test(h), `${fn.name} must disclose`);
  }
});

test('preconnectResult warms the affiliate host and the merchant host', () => {
  const made = [];
  const origDoc = globalThis.document;
  globalThis.document = {
    head: { appendChild: (el) => made.push(el) },
    createElement: (tag) => ({ tag, rel: '', href: '', crossOrigin: '' }),
    addEventListener: () => {},
  };
  try {
    preconnectResult({ url: 'https://merchant.example/p', affiliate: { url: 'https://track.example/t' } });
    assert.deepEqual(made.map((l) => l.href), [
      'https://track.example',
      'https://merchant.example',
    ]);
  } finally {
    globalThis.document = origDoc;
  }
});

test('preconnectTo dedupes per origin, refuses non-http schemes, and omits crossorigin', () => {
  const made = [];
  const origDoc = globalThis.document;
  globalThis.document = {
    head: { appendChild: (el) => made.push(el) },
    createElement: (tag) => ({ tag, rel: '', href: '', crossOrigin: '' }),
    addEventListener: () => {},
  };
  try {
    preconnectTo('https://track.vcommission.com/a');
    preconnectTo('https://track.vcommission.com/b');
    preconnectTo('http://merchant.example/x');
    preconnectTo('javascript:alert(1)');
    preconnectTo('data:text/html,x');
    preconnectTo('');
    assert.equal(made.length, 2, 'expected two deduped origins, got ' + made.length);
    assert.ok(made.every((l) => l.rel === 'preconnect'));
    assert.ok(made.every((l) => !l.crossOrigin), 'must not use crossorigin: a click is a plain top-level navigation');
    assert.deepEqual(made.map((l) => l.href), [
      'https://track.vcommission.com',
      'http://merchant.example',
    ]);
  } finally {
    globalThis.document = origDoc;
  }
});

test('initResultLinkPreconnect wires delegated hover/touch handlers', () => {
  const made = [];
  const listeners = {};
  class FakeEl {}
  globalThis.Element = FakeEl;
  const origDoc = globalThis.document;
  globalThis.document = {
    head: { appendChild: (el) => made.push(el) },
    createElement: (tag) => ({ tag, rel: '', href: '', crossOrigin: '' }),
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
  };
  try {
    initResultLinkPreconnect();
    assert.ok(listeners.mouseover && listeners.mouseover.length, 'missing mouseover');
    assert.ok(listeners.touchstart && listeners.touchstart.length, 'missing touchstart');

    const anchor = (href) => {
      const el = new FakeEl();
      el.getAttribute = (x) => (x === 'href' ? href : null);
      el.closest = () => el;
      return { target: el };
    };
    listeners.mouseover.forEach((fn) => fn(anchor('https://warm-origin.example/p1')));
    listeners.touchstart.forEach((fn) => fn(anchor('https://warm-origin.example/p1')));
    assert.equal(made.length, 1, 'expected one preconnect, got ' + made.length);
    assert.equal(made[0].href, 'https://warm-origin.example');
    assert.equal(made[0].href, 'https://warm-origin.example');
  } finally {
    globalThis.document = origDoc;
  }
});

test('resultTarget prefers affiliate.url and never returns a non-http scheme', () => {
  assert.equal(resultTarget({ url: 'https://a.example', affiliate: { url: 'https://b.example/t' } }), 'https://b.example/t');
  assert.equal(resultTarget({ url: 'https://a.example' }), 'https://a.example');
  assert.equal(resultTarget({ url: 'https://a.example', affiliate: { url: 'javascript:alert(1)' } }), 'https://a.example');
  assert.equal(resultTarget({ url: 'not-a-url' }), '');
  assert.equal(resultTarget(null), '');
  assert.equal(resultTarget({}), '');
});

test('resultOrigin always reports the merchant, never the redirector', () => {
  assert.equal(resultOrigin({ url: 'https://merchant.example/p', affiliate: { url: 'https://track.example/t' } }), 'https://merchant.example/p');
  assert.equal(resultOrigin({ url: 'https://merchant.example/p' }), 'https://merchant.example/p');
  assert.equal(resultOrigin({ affiliate: { url: 'https://track.example/t' } }), 'https://track.example/t');
  assert.equal(resultOrigin(null), '');
});

test('hasAffiliate follows disclosed/url presence', () => {
  assert.equal(hasAffiliate({ url: 'https://a.example' }), false);
  assert.equal(hasAffiliate({ url: 'https://a.example', affiliate: null }), false);
  assert.equal(hasAffiliate({ url: 'https://a.example', affiliate: { url: 'https://b.example/t' } }), true);
  assert.equal(hasAffiliate({ url: 'https://a.example', affiliate: { disclosed: true } }), true);
  assert.equal(hasAffiliate({ url: 'https://a.example', affiliate: { url: '', disclosed: false } }), false);
});

test('shoppingCard renders unpriced web/store cards when commerce is null', () => {
  const unpriced = {
    title: 'Buy Jeans for Men at Ajio',
    url: 'https://www.ajio.com/s1/jeans',
    affiliate: { url: 'https://track.vcommission.com/c?u=1', network: 'vCommission', disclosed: true },
    commerce: null,
  };
  const h = shoppingCard(unpriced);
  assert.ok(h.includes('href="https://track.vcommission.com/c?u=1"'), 'must still use tracked href');
  assert.ok(!/class="shop-price"/.test(h), 'must not render a price when there is none');
  const meta = (h.match(/shop-meta">([^<]*)</) || [])[1] || '';
  assert.ok(/ajio\.com/.test(meta), `meta should show merchant, got "${meta}"`);
  assert.ok(!/track\.vcommission/.test(meta), 'meta must not show the redirector');
});

test('shoppingCard prefers commerce.data over top-level price', () => {
  const r = {
    title: 'Jeans',
    url: 'https://merchant.example/p',
    price: 999,
    currency: 'INR',
    commerce: { data: { name: 'Jeans', price: 55, currency: 'USD', merchant: 'clubvest.com' } },
  };
  const h = shoppingCard(r);
  assert.ok(/\$55\.00/.test(h), 'should prefer commerce.data.price/currency, got: ' + h.match(/shop-price">([^<]*)/)?.[1]);
  assert.ok(!/999/.test(h), 'should not fall back to a worse top-level price');
});

test('shoppingCard falls back to top-level price when commerce.data lacks price', () => {
  const r = {
    title: 'Jeans',
    url: 'https://merchant.example/p',
    price: 2249,
    currency: 'INR',
    commerce: { data: { name: 'Jeans', merchant: 'digit.in' } },
  };
  const h = shoppingCard(r);
  assert.ok(/2,?249/.test(h) || /2249/.test(h), 'should use top-level price');
});

test('shopping request omits hardcoded country and does not inherit snapshot_id', async () => {
  const mod = await import('../src/api.js');
  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ results: [], total: 0 }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await mod.shopping('ajio jeans', { limit: 10 }, {});
    assert.equal(calls.length, 1, 'expected one request');
    assert.ok(calls[0].includes('/shopping'), `expected /shopping, got ${calls[0]}`);
    assert.ok(!calls[0].includes('country='), `shopping should rely on forwarded viewer IP geo, got ${calls[0]}`);
    assert.ok(!calls[0].includes('snapshot_id'), 'shopping should not inherit a /search snapshot');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('mergeShoppingResults merges /search.shopping and /shopping, dedupes, and puts priced cards first', () => {
  const strip = [
    { title: 'Flipkart iPhone 15', url: 'https://www.flipkart.com/iphone-15', price: 59900, currency: 'INR' },
  ];
  const endpoint = [
    { title: 'Best Buy iPhone 15', url: 'https://www.bestbuy.com/iphone-15' },
    { title: 'Flipkart iPhone 15 dup', url: 'https://www.flipkart.com/iphone-15' },
    { title: 'Digit iPhone 15 Pro', url: 'https://www.digit.in/iphone-15', commerce: { data: { price: 134900, currency: 'INR' } } },
  ];
  const merged = mergeShoppingResults(strip, endpoint);
  assert.deepEqual(
    merged.map((r) => r.url),
    ['https://www.flipkart.com/iphone-15', 'https://www.digit.in/iphone-15', 'https://www.bestbuy.com/iphone-15'],
  );
});
