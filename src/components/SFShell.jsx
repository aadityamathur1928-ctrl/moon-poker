'use client';

// ═══════════════════════════════════════════════════════════════════════════
// SFShell — the shared "Straight Flush" page chrome: themed root, animated
// aurora/horizon/starfield background, and the top header (brand + Play/Review/
// Profile nav + theme switcher + user chip + sign-out). Extracted so every
// page (home, review, profile…) wears the exact same shell and theme, wired to
// the persisted theme preference and the signed-in user. Pages render their own
// content inside <main className="sf-main"> as children.
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import useAuth from '../lib/auth';
import '../app/straightflush.css';

export const THEMES = {
  red: { g0: '#151109', g1: '#611f30', g2: '#3d1622', g3: '#200f16', amb: '#e0663f', rim: '#eda079', sf: '#2a1c13' },
  green: { g0: '#0b1512', g1: '#1f6040', g2: '#123b27', g3: '#0b2018', amb: '#34d399', rim: '#8fe6b6', sf: '#132420' },
  purple: { g0: '#120e1a', g1: '#3f2168', g2: '#261646', g3: '#150e26', amb: '#a98bff', rim: '#c9b6ff', sf: '#1d1430' },
};

const STARS = [
  { top: '11%', left: '16%', width: 3, height: 3, background: '#fff', animationDelay: '0s' },
  { top: '20%', left: '30%', width: 2, height: 2, background: '#cfe6ff', animationDelay: '.8s' },
  { top: '8%', left: '52%', width: 2, height: 2, background: '#fff', animationDelay: '1.4s' },
  { top: '16%', left: '70%', width: 3, height: 3, background: '#ffe6c9', animationDelay: '.4s' },
  { top: '26%', left: '84%', width: 2, height: 2, background: '#fff', animationDelay: '2s' },
  { top: '33%', left: '9%', width: 2, height: 2, background: '#e7d6ff', animationDelay: '1s' },
  { top: '6%', left: '88%', width: 2, height: 2, background: '#fff', animationDelay: '.2s' },
  { top: '38%', left: '44%', width: 2, height: 2, background: '#cfe6ff', animationDelay: '1.7s' },
  { top: '24%', left: '62%', width: 2, height: 2, background: '#fff', animationDelay: '.9s' },
];

// active-nav helper: which nav item matches the current path.
const NAV = [
  { label: 'Play', href: '/' },
  { label: 'Review', href: '/review' },
  { label: 'Profile', href: '/profile' },
];

export default function SFShell({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const refreshUser = useAuth((s) => s.refresh);

  useEffect(() => { refreshUser(); }, [refreshUser]);

  const [theme, setTheme] = useState(() => {
    try { const t = localStorage.getItem('sf_theme'); if (t && THEMES[t]) return t; } catch {}
    return 'red';
  });
  const [profileOpen, setProfileOpen] = useState(false);

  const th = THEMES[theme] || THEMES.red;
  const pickTheme = (name) => { setTheme(name); try { localStorage.setItem('sf_theme', name); } catch {} };
  const ring = (name, col) => (theme === name ? `0 0 0 2px var(--color-bg),0 0 0 4px ${col}` : 'none');

  const displayName = user?.displayName || 'guest';
  const initials = displayName.slice(0, 2).toUpperCase();
  const targetRating = Math.round(user?.ratings?.nlhe?.rating ?? 1000);
  const puzzleRating = Math.round(user?.puzzleRating?.rating ?? 1000);

  const goProfile = () => router.push('/profile');
  const doSignOut = async () => { setProfileOpen(false); await logout(); router.replace('/login'); };

  const rootStyle = {
    '--glow': '65',
    '--g0': th.g0, '--g1': th.g1, '--g2': th.g2, '--g3': th.g3,
    '--amb': th.amb, '--rim': th.rim, '--sf': th.sf,
  };

  return (
    <div className="sf" style={rootStyle}>
      {/* animated aurora + horizon + starfield background */}
      <div className="sf-bg">
        <div className="sf-bg__grad" />
        <div className="sf-bg__horizon" />
        <div className="sf-bg__rim" />
        <div className="sf-aur sf-aur--1" />
        <div className="sf-aur sf-aur--2" />
        <div className="sf-aur sf-aur--3" />
        {STARS.map((s, i) => <span key={i} className="sf-star" style={s} />)}
      </div>

      {/* header */}
      <header className="sf-header">
        <button className="sf-brand" onClick={() => router.push('/')}>
          <span className="sf-brand__mark">♠</span>
          <span className="sf-brand__name">Straight <span className="sf-accent">Flush</span></span>
        </button>
        <nav className="sf-nav">
          {NAV.map((n) => (
            <button
              key={n.href}
              className={`sf-navlink ${pathname === n.href ? 'sf-navlink--active' : ''}`}
              onClick={() => router.push(n.href)}
            >
              {n.label}
            </button>
          ))}
        </nav>
        <div className="sf-header__right">
          <div className="sf-themes">
            <button className="sf-theme sf-theme--red" title="Red" aria-label="Red theme" onClick={() => pickTheme('red')} style={{ boxShadow: ring('red', '#e8734a') }} />
            <button className="sf-theme sf-theme--green" title="Green" aria-label="Green theme" onClick={() => pickTheme('green')} style={{ boxShadow: ring('green', '#4ade8a') }} />
            <button className="sf-theme sf-theme--purple" title="Purple" aria-label="Purple theme" onClick={() => pickTheme('purple')} style={{ boxShadow: ring('purple', '#b79bff') }} />
          </div>
          <button className="sf-userchip" onClick={() => setProfileOpen((v) => !v)}>
            <span className="sf-userchip__avatar">{initials}</span>
            <span className="sf-userchip__meta">
              <span className="sf-userchip__name">{displayName}</span>
              <span className="sf-userchip__sub"><span className="sf-onlinedot" />online</span>
            </span>
          </button>
          <button className="sf-signout" onClick={doSignOut}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></svg>
            Sign out
          </button>
          {profileOpen && (
            <div className="sf-profilepop">
              <div className="sf-profilepop__label">Signed in as</div>
              <div className="sf-profilepop__name">{displayName}</div>
              <div className="sf-hr" />
              <div className="sf-profilepop__row"><span>Glicko rating</span><span>{targetRating.toLocaleString()}</span></div>
              <div className="sf-profilepop__row"><span>Puzzle rating</span><span>{puzzleRating.toLocaleString()}</span></div>
              <button className="sf-btn sf-btn--primary sf-btn--block" onClick={goProfile}>View profile</button>
            </div>
          )}
        </div>
      </header>

      <main className="sf-main">{children}</main>
    </div>
  );
}
