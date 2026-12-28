import { fetchJson } from './api.js';

export const ANON_STORAGE_KEY = 'intentforge.anonOwner';

/** Loose UUID shape check matching the gateway's valid_owner_ref. */
export function isUuidLike(s) {
  if (typeof s !== 'string' || s.length !== 36) return false;
  for (let i = 0; i < 36; i += 1) {
    const c = s[i];
    if (i === 8 || i === 13 || i === 18 || i === 23) {
      if (c !== '-') return false;
    } else if (!/^[0-9a-fA-F]$/.test(c)) {
      return false;
    }
  }
  return true;
}

let memoryFallback = null;

function defaultStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function randomUuidV4() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Persistent anonymous owner id (survives reloads; per-browser capability). */
export function getAnonymousOwnerId(storage) {
  const store = storage === undefined ? defaultStorage() : storage;
  try {
    const existing = store ? store.getItem(ANON_STORAGE_KEY) : memoryFallback;
    if (isUuidLike(existing)) return existing;
    const created = randomUuidV4();
    if (store) store.setItem(ANON_STORAGE_KEY, created);
    else memoryFallback = created;
    return created;
  } catch {
    if (!memoryFallback) memoryFallback = randomUuidV4();
    return memoryFallback;
  }
}

export function clearAnonymousOwnerId(storage) {
  const store = storage === undefined ? defaultStorage() : storage;
  try {
    if (store) store.removeItem(ANON_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  memoryFallback = null;
}

/**
 * Pure header builder (unit-tested):
 * - signed in: Authorization Bearer JWT (anon header only when claiming)
 * - anonymous: X-Anonymous-Owner only
 */
export function buildGoalsHeaders({ accessToken = null, anonId = null, includeAnon = false } = {}) {
  const headers = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
    if (includeAnon && anonId) headers['X-Anonymous-Owner'] = anonId;
  } else if (anonId) {
    headers['X-Anonymous-Owner'] = anonId;
  }
  return headers;
}

/**
 * Goals API client. `getAccessToken` is async () => string|null (Supabase
 * session token when signed in). `fetchImpl` injectable for tests.
 */
export function createGoalsApi({ getAccessToken, storage, fetchImpl } = {}) {
  const doFetch = fetchImpl || fetchJson;
  const anonId = () => getAnonymousOwnerId(storage);

  async function headers(includeAnon = false) {
    const token = getAccessToken ? await getAccessToken() : null;
    return buildGoalsHeaders({ accessToken: token, anonId: anonId(), includeAnon });
  }

  async function call(path, { method = 'GET', body, includeAnon = false } = {}) {
    return doFetch(path, {}, { method, body, headers: await headers(includeAnon) });
  }

  return {
    anonymousId: anonId,
    clearAnonymous: () => clearAnonymousOwnerId(storage),
    list: () => call('/goals'),
    listAsAnonymous: () =>
      doFetch('/goals', {}, { headers: buildGoalsHeaders({ anonId: anonId() }) }),
    create: (goal) => call('/goals', { method: 'POST', body: { goal } }),
    quick: (goal) => call('/goals/quick', { method: 'POST', body: { goal } }),
    answers: (goalId, answers) =>
      call(`/goals/${encodeURIComponent(goalId)}/answers`, { method: 'POST', body: { answers } }),
    get: (goalId) => call(`/goals/${encodeURIComponent(goalId)}`),
    setProgress: (goalId, phaseId, isCompleted) =>
      call(`/goals/${encodeURIComponent(goalId)}/progress`, {
        method: 'POST',
        body: { phase_id: phaseId, is_completed: Boolean(isCompleted) },
      }),
    completePhase: (goalId, phaseId) =>
      call(`/goals/${encodeURIComponent(goalId)}/phases/${encodeURIComponent(phaseId)}/complete`, { method: 'POST' }),
    leaderboard: () => doFetch('/goals/leaderboard', {}),
    claim: async (accessToken) =>
      doFetch('/goals/claim', {}, {
        method: 'POST',
        headers: buildGoalsHeaders({ accessToken, anonId: anonId(), includeAnon: true }),
      }),
  };
}
