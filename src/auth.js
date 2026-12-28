import { createClient } from '@supabase/supabase-js';

/**
 * Supabase auth (Google OAuth). Browser config comes from the publishable
 * key — safe to embed by design (it is not a secret; access control is
 * enforced server-side/RLS + gateway JWT validation).
 */
export function supabaseConfig(env) {
  const source = env ?? (typeof import.meta !== 'undefined' ? import.meta.env : undefined) ?? {};
  const url = source.VITE_SUPABASE_URL || '';
  const key = source.VITE_SUPABASE_PUBLISHABLE_KEY || '';
  return { url, key, configured: Boolean(url && key) };
}

let client = null;

export function getSupabase() {
  if (client) return client;
  const { url, key, configured } = supabaseConfig();
  if (!configured) return null;
  client = createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}

export function authConfigured() {
  return supabaseConfig().configured;
}

export async function getSession() {
  const sb = getSupabase();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session || null;
}

export async function signInWithGoogle() {
  const sb = getSupabase();
  if (!sb) {
    throw new Error('Google sign-in is not configured in this build (missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY). Anonymous goals still work.');
  }
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin + window.location.pathname,
      queryParams: { access_type: 'offline', prompt: 'consent' },
    },
  });
  if (error) throw error;
}

/** Alias names used by the goals controller. */
export const signInWithGoogleOAuth = signInWithGoogle;

export async function signOut() {
  const sb = getSupabase();
  if (sb) await sb.auth.signOut();
}

export function onAuthChange(cb) {
  const sb = getSupabase();
  if (!sb) {
    cb(null);
    return () => {};
  }
  const { data } = sb.auth.onAuthStateChange((_event, session) => cb(session));
  return () => data.subscription.unsubscribe();
}

/** Extract an OAuth error message from redirect URL parts (pure). */
export function parseAuthError(search, hash) {
  const fromHash = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const fromQuery = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const err =
    fromHash.get('error_description') ||
    fromQuery.get('error_description') ||
    fromHash.get('error') ||
    fromQuery.get('error');
  return err ? String(err) : '';
}
