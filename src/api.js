// IntentForge gateway client. All paths are relative to the API base,
// which defaults to the same-origin `/api` proxy prefix (see vite.config.js
// and README — the gateway sends no CORS headers).

export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/**
 * Resolve the API base URL.
 * - `?apiBase=http://...` URL override is honoured only on localhost
 *   (dev convenience, e.g. a local port-forwarder to the gateway).
 * - Otherwise VITE_API_BASE at build time, else same-origin `/api`.
 */
export function resolveApiBase() {
  if (typeof location !== 'undefined') {
    const override = new URLSearchParams(location.search).get('apiBase');
    if (override && /^https?:\/\//.test(override)) {
      try {
        const u = new URL(override);
        if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
          return override.replace(/\/$/, '');
        }
      } catch {
        /* fall through to default */
      }
    }
  }
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE
      : undefined;
  return (envBase || '/api').replace(/\/$/, '');
}

export async function fetchJson(path, params = {}, { signal, timeoutMs = 45000, method = 'GET', body, headers } = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const url = `${resolveApiBase()}${path}${qs.toString() ? `?${qs}` : ''}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  let resp;
  try {
    resp = await fetch(url, {
      signal: controller.signal,
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(headers || {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (e && e.name === 'AbortError' && signal && !signal.aborted) {
      throw new ApiError('The search timed out — the gateway may be busy. Please retry.', 0);
    }
    if (e && e.name === 'AbortError') throw e;
    throw new ApiError('Could not reach the search service. Check your connection and retry.', 0);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }

  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!resp.ok) {
    const serverMsg = data && (data.message || data.error);
    const hasServerMsg = typeof serverMsg === 'string' && serverMsg.length > 0;
    if (resp.status >= 502 && !hasServerMsg) {
      throw new ApiError(
        'The search service is unreachable right now (gateway error). Please retry in a moment.',
        resp.status,
      );
    }
    throw new ApiError(
      typeof serverMsg === 'string' && serverMsg ? serverMsg : `Search service returned HTTP ${resp.status}.`,
      resp.status,
    );
  }
  if (data === null) throw new ApiError('The search service returned an unreadable response.', resp.status);
  return data;
}

export const searchFast = (q, limit = 10, opts) =>
  fetchJson('/search/fast', { q, limit }, opts);

// Shopping tab endpoint. Returns the commercial result set (with commerce,
// affiliate and offer_comparisons), geo-filtered by the gateway.
//
// The gateway resolves geo from the request IP. When the UI sits behind a
// proxy/CDN edge that isn't in India (or the user's IP isn't), geo can come
// back as SG/US and the IN shopping filter won't fire — so we pin it with
// ?country=IN, which the gateway applies before geo_key/cache/SearXNG. Without
// this, /shopping returns unfiltered foreign-priced rows.
export const shopping = (q, { limit = 24, offset = 0, snapshotId } = {}, opts) =>
  fetchJson('/shopping', {
    q,
    limit,
    offset,
    country: 'IN',
    snapshot_id: snapshotId || undefined,
  }, opts);

export const search = (q, { limit = 24, offset = 0, snapshotId } = {}, opts) =>
  fetchJson('/search', { q, limit, offset, snapshot_id: snapshotId || undefined }, opts);

export const vertical = (name, q, limit = 30, opts) =>
  fetchJson(`/${name}`, { q, limit }, opts);
