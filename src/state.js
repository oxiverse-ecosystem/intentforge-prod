// URL state + filter-to-operator translation. Pure functions (no DOM),
// unit-tested in tests/ui.test.mjs.

export const TABS = ['web', 'images', 'videos', 'news', 'shopping'];
export const TIME_RANGES = { day: 1, week: 7, month: 30, year: 365 };
export const FILE_TYPES = ['pdf', 'doc', 'xls', 'ppt', 'txt'];

export function defaultState() {
  return { q: '', tab: 'web', offset: 0, snapshotId: null, time: '', site: '', fileType: '' };
}

export function parseState(searchString) {
  const p = new URLSearchParams(searchString.startsWith('?') ? searchString.slice(1) : searchString);
  const tab = p.get('tab');
  const offsetRaw = Number.parseInt(p.get('offset') || '0', 10);
  const time = p.get('time') || '';
  const fileType = (p.get('filetype') || '').toLowerCase();
  return {
    q: p.get('q') || '',
    tab: TABS.includes(tab) ? tab : 'web',
    offset: Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0,
    snapshotId: p.get('snapshot_id') || null,
    time: TIME_RANGES[time] ? time : '',
    site: p.get('site') || '',
    fileType: FILE_TYPES.includes(fileType) ? fileType : '',
  };
}

export function toSearchParams(state) {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.tab && state.tab !== 'web') p.set('tab', state.tab);
  if (state.offset) p.set('offset', String(state.offset));
  if (state.snapshotId) p.set('snapshot_id', state.snapshotId);
  if (state.time) p.set('time', state.time);
  if (state.site) p.set('site', state.site);
  if (state.fileType) p.set('filetype', state.fileType);
  return p;
}

/** Normalize a user-typed site filter to a bare hostname, or '' if invalid. */
export function cleanSite(input) {
  if (!input) return '';
  let s = String(input).trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '').replace(/\/.*$/, '').split(/[?#\s]/)[0];
  s = s.replace(/^www\./, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : '';
}

function isoDateUTC(d) {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Build the effective gateway query: user query + filter operators.
 * The gateway parses site:/filetype:/after: from `q` and reports which
 * constraints it applied or ignored — the UI surfaces that honestly
 * (date filters are fail-open server-side: dateless results are kept).
 */
export function buildEffectiveQuery(state, today = new Date()) {
  const parts = [];
  const q = (state.q || '').trim();
  if (q) parts.push(q);
  const site = cleanSite(state.site);
  if (site) parts.push(`site:${site}`);
  const ft = (state.fileType || '').toLowerCase();
  if (FILE_TYPES.includes(ft)) parts.push(`filetype:${ft}`);
  const days = TIME_RANGES[state.time];
  if (days) {
    const from = new Date(today.getTime() - days * 24 * 60 * 60 * 1000);
    parts.push(`after:${isoDateUTC(from)}`);
  }
  return parts.join(' ');
}

export function hasFilters(state) {
  return Boolean(state.time || cleanSite(state.site) || state.fileType);
}
