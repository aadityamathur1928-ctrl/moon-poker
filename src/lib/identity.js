// Identity bridge. Auth is the source of truth (httpOnly session cookie →
// useAuth store). This mirrors the authenticated user into a synchronous
// getIdentity() that existing components/pages read, so they didn't all need
// rewriting. Falls back to a cached value while the session hydrates.
'use client';

import useAuth from './auth';

const KEY = 'moonpoker.identity';

// Keep a localStorage mirror in sync with the auth store so getIdentity() is
// synchronous and stable across reloads (until /api/auth/me confirms).
if (typeof window !== 'undefined') {
  useAuth.subscribe((s) => {
    if (s.user) {
      try { localStorage.setItem(KEY, JSON.stringify({ userId: s.user.id, name: s.user.displayName })); } catch {}
    } else if (s.status === 'anon') {
      try { localStorage.removeItem(KEY); } catch {}
    }
  });
}

export function getIdentity() {
  // Prefer the live auth store.
  const u = useAuth.getState().user;
  if (u) return { userId: u.id, name: u.displayName };
  // Fall back to the last known session while hydrating.
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
  }
  return { userId: 'anon', name: 'Guest' };
}

export function setDisplayName(name) {
  const id = getIdentity();
  id.name = name;
  try { localStorage.setItem(KEY, JSON.stringify(id)); } catch {}
  return id;
}
