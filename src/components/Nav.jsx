'use client';

import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import useSocket from '../lib/socket';
import useAuth from '../lib/auth';

const LINKS = [
  { href: '/', label: 'Play' },
  { href: '/drill', label: 'Drills' },
  { href: '/review', label: 'Review' },
  { href: '/profile', label: 'Profile' },
];

// Home (/), Review, and Profile all ship the Straight Flush header (SFShell),
// the table page is immersive, and the auth screens have no chrome.
const HIDE_ON = ['/', '/review', '/profile', '/login', '/signup'];

export default function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const connected = useSocket((s) => s.connected);
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);

  // Hide chrome on the home screen, the immersive table page, and auth screens.
  if (pathname?.startsWith('/table/') || HIDE_ON.includes(pathname)) return null;
  if (!user) return null; // AuthGate handles the redirect; no nav for anon.

  const initials = (user.displayName || 'MP').slice(0, 2).toUpperCase();
  const doLogout = async () => { await logout(); router.replace('/login'); };

  return (
    <nav className="mp-nav">
      <Link href="/" className="mp-brand">
        <span className="moon">🌙</span> Moon<b>Poker</b>
      </Link>
      <div className="mp-navlinks">
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={`mp-navlink ${pathname === l.href ? 'active' : ''}`}>
            {l.label}
          </Link>
        ))}
      </div>
      <div className="mp-nav-spacer" />
      <div className="mp-user">
        <div className="mp-avatar">{initials}</div>
        <div className="mp-user-meta">
          <div className="name">{user.displayName}</div>
          <div className="sub row" style={{ gap: 6 }}>
            <span className={`mp-conn ${connected ? 'on' : ''}`} />
            {connected ? 'online' : 'connecting…'}
          </div>
        </div>
      </div>
      <button className="btn btn-ghost btn-sm" style={{ marginLeft: 8 }} onClick={doLogout}>Sign out</button>
    </nav>
  );
}
