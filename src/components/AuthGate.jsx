'use client';

// Hydrates the session on load and gates the app. Unauthenticated visitors to
// any protected route are sent to /signup (not a 404). Public routes: /login,
// /signup. Once authenticated, the socket auto-connects (it waits for a token).
import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import useAuth from '../lib/auth';
import useSocket from '../lib/socket';

const PUBLIC = ['/login', '/signup'];

export default function AuthGate({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const refresh = useAuth((s) => s.refresh);
  const connect = useSocket((s) => s.connect);
  const redirectedTo = useRef(null);

  // Hydrate the session once on mount.
  useEffect(() => { refresh(); }, [refresh]);

  // Redirect unauthenticated users off protected routes — but only ONCE per
  // target. Without this guard, a transient /api/auth/me failure flips status to
  // 'anon', the effect re-runs every render, and router.replace('/signup') fires
  // in a tight loop — enough concurrent RSC fetches to exhaust the browser's
  // connection pool (net::ERR_INSUFFICIENT_RESOURCES), which then makes the next
  // refresh() fail too, wedging the app on the loading splash. Fire once and stop.
  useEffect(() => {
    if (status !== 'anon' || PUBLIC.includes(pathname)) { redirectedTo.current = null; return; }
    const next = pathname && pathname !== '/' ? `?next=${encodeURIComponent(pathname)}` : '';
    const dest = `/signup${next}`;
    if (redirectedTo.current === dest) return; // already sent there; don't loop
    redirectedTo.current = dest;
    router.replace(dest);
  }, [status, pathname, router]);

  // Connect the realtime socket once authenticated.
  useEffect(() => { if (user) connect(); }, [user, connect]);

  const isPublic = PUBLIC.includes(pathname);

  // While the session is resolving on a protected route, hold a light splash so
  // we don't flash protected UI before the redirect decision.
  if (!isPublic && (status === 'idle' || status === 'loading')) {
    return (
      <div style={{ minHeight: '70vh', display: 'grid', placeItems: 'center', color: 'var(--text-dim)' }}>
        <div className="pulse" style={{ fontWeight: 700 }}>🌙 Loading Moon Poker…</div>
      </div>
    );
  }
  if (!isPublic && status === 'anon') return null; // redirecting

  return children;
}
