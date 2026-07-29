// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — client auth store. The session lives in an httpOnly cookie the
// server sets; this store hydrates the current user (and the WS token) from
// /api/auth/me and exposes login / signup / logout.
// ═══════════════════════════════════════════════════════════════════════════
'use client';

import { create } from 'zustand';

const useAuth = create((set, get) => ({
  user: null,        // { id, displayName, email, ... } | null
  token: null,       // JWT for the WS handshake
  status: 'idle',    // 'idle' | 'loading' | 'authed' | 'anon'
  error: null,

  // Fetch the current session. Returns the user or null.
  // Only a *definitive* server answer (authenticated true/false) changes status
  // to 'authed'/'anon'. A network/transport failure (offline, or the browser
  // running out of connection slots) is transient — we must NOT declare the user
  // 'anon' on it, or a momentary hiccup logs you out and can trigger a redirect
  // storm. On such a failure we keep any prior authed state, or stay 'loading'.
  refresh: async () => {
    if (get().status !== 'authed') set({ status: 'loading' });
    try {
      const r = await fetch('/api/auth/me', { cache: 'no-store' });
      if (!r.ok) throw new Error(`me ${r.status}`);
      const d = await r.json();
      if (d.authenticated) { set({ user: d.user, token: d.token, status: 'authed', error: null }); return d.user; }
      set({ user: null, token: null, status: 'anon' });
      return null;
    } catch {
      // Transient transport error — don't flip to 'anon'. Preserve authed session
      // if we had one; otherwise remain 'loading' so AuthGate keeps the splash and
      // a later refresh() can resolve it, rather than redirect-looping.
      if (get().status === 'authed' && get().user) return get().user;
      set({ status: 'loading' });
      return null;
    }
  },

  signup: async ({ email, password, displayName }) => {
    set({ error: null });
    const r = await fetch('/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, displayName }) });
    const d = await r.json();
    if (!r.ok) { set({ error: d.error || 'Sign-up failed.' }); return { ok: false, error: d.error }; }
    set({ user: d.user, token: d.token, status: 'authed', error: null });
    return { ok: true, user: d.user };
  },

  // "Continue with Google" — sign in by Gmail address (no password).
  google: async ({ email, displayName }) => {
    set({ error: null });
    const r = await fetch('/api/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, displayName }) });
    const d = await r.json();
    if (!r.ok) { set({ error: d.error || 'Google sign-in failed.' }); return { ok: false, error: d.error }; }
    set({ user: d.user, token: d.token, status: 'authed', error: null });
    return { ok: true, user: d.user };
  },

  login: async ({ email, password }) => {
    set({ error: null });
    const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const d = await r.json();
    if (!r.ok) { set({ error: d.error || 'Login failed.' }); return { ok: false, error: d.error }; }
    set({ user: d.user, token: d.token, status: 'authed', error: null });
    return { ok: true, user: d.user };
  },

  logout: async () => {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch {}
    set({ user: null, token: null, status: 'anon' });
  },
}));

export default useAuth;
