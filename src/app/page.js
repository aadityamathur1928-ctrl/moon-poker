'use client';

// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — home / lobby ("Straight Flush"). A faithful rebuild of the
// design mockup, wired to the real app: live lobby over the WebSocket store,
// real matchmaking (findMatch), real create-table (createRoom), and the signed-
// in user's real rating/name from the auth store. Ships its own full header, so
// the global <Nav> is hidden on this route (see components/Nav.jsx).
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import useSocket, { onRoomCreated, onMatchFound } from '../lib/socket';
import useAuth from '../lib/auth';
import { FORMAT_LABELS } from '../domain/constants';
import { playTick } from '../lib/tableSounds';
import './straightflush.css';

// Aurora / accent palettes for the three themes (mirrors the mockup exactly).
const THEMES = {
  red: { g0: '#151109', g1: '#611f30', g2: '#3d1622', g3: '#200f16', amb: '#e0663f', rim: '#eda079', sf: '#2a1c13' },
  green: { g0: '#0b1512', g1: '#1f6040', g2: '#123b27', g3: '#0b2018', amb: '#34d399', rim: '#8fe6b6', sf: '#132420' },
  purple: { g0: '#120e1a', g1: '#3f2168', g2: '#261646', g3: '#150e26', amb: '#a98bff', rim: '#c9b6ff', sf: '#1d1430' },
};

const laneColor = (lane) => ({ ranked: '#34d399', casual: '#5b9dff', solo: '#a98bff' }[lane] || '#d09a45');

export default function Home() {
  const router = useRouter();

  const connect = useSocket((s) => s.connect);
  const connected = useSocket((s) => s.connected);
  const lobby = useSocket((s) => s.lobby);
  const refreshLobby = useSocket((s) => s.refreshLobby);
  const createRoom = useSocket((s) => s.createRoom);
  const findMatch = useSocket((s) => s.findMatch);
  const toast = useSocket((s) => s.toast);

  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const refreshUser = useAuth((s) => s.refresh);

  // Pull the latest profile when landing here, so the stat card reflects the
  // hand you just played (last hand + win streak) rather than a stale snapshot.
  useEffect(() => { refreshUser(); }, [refreshUser]);

  // Lazy init from the saved preference (client-only; no effect → no cascading render).
  const [theme, setTheme] = useState(() => {
    try { const t = localStorage.getItem('sf_theme'); if (t && THEMES[t]) return t; } catch {}
    return 'red';
  });
  const [profileOpen, setProfileOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [mm, setMm] = useState(null);         // matchmaking overlay: { mode, stage, elapsed, count }
  const [localToast, setLocalToast] = useState(null);

  const mmTimers = useRef({});
  const flash = (msg) => { setLocalToast(msg); clearTimeout(mmTimers.current.toast); mmTimers.current.toast = setTimeout(() => setLocalToast(null), 2600); };

  // ── matchmaking (kicks the real matchmaker; overlay is cosmetic timing) ─────
  const startMatch = (mode) => {
    setMm((cur) => {
      if (cur) return cur;
      findMatch(mode === 'ranked' ? { rated: true, format: 'nlhe', rulesetId: 'nlhe-standard' } : { rated: false, format: 'nlhe' });
      clearInterval(mmTimers.current.int);
      mmTimers.current.int = setInterval(() => {
        setMm((m) => (m ? { ...m, elapsed: m.elapsed + 1, count: Math.min(999, m.count + Math.floor(3 + Math.random() * 9)) } : m));
      }, 300);
      clearTimeout(mmTimers.current.found);
      mmTimers.current.found = setTimeout(() => setMm((m) => (m ? { ...m, stage: 'found' } : m)), 2200);
      return { mode, stage: 'searching', elapsed: 0, count: 0 };
    });
  };
  const cancelMatch = () => {
    clearInterval(mmTimers.current.int);
    clearTimeout(mmTimers.current.found);
    setMm(null);
    flash('Search cancelled');
  };

  // ── socket wiring ──────────────────────────────────────────────────────────
  useEffect(() => {
    connect();
    onRoomCreated((roomId) => router.push(`/table/${roomId}`));
    onMatchFound((roomId) => { setMm(null); router.push(`/table/${roomId}`); });
  }, [connect, router]);

  useEffect(() => {
    if (!connected) return;
    refreshLobby();
    const iv = setInterval(refreshLobby, 4000);
    return () => clearInterval(iv);
  }, [connected, refreshLobby]);

  useEffect(() => () => { clearInterval(mmTimers.current.int); clearTimeout(mmTimers.current.found); clearTimeout(mmTimers.current.toast); }, []);

  // ── theme (persisted) ──────────────────────────────────────────────────────
  const pickTheme = (name) => { setTheme(name); try { localStorage.setItem('sf_theme', name); } catch {} };
  const th = THEMES[theme] || THEMES.red;

  // ── real user stats ────────────────────────────────────────────────────────
  const displayName = user?.displayName || 'guest';
  const initials = displayName.slice(0, 2).toUpperCase();
  const targetRating = Math.round(user?.ratings?.nlhe?.rating ?? 1000);
  const puzzleRating = Math.round(user?.puzzleRating?.rating ?? 1000);
  const winStreak = user?.stats?.winStreak ?? 0;

  // "Today" cutoff, sampled once on mount (kept out of render to stay pure).
  const [dayCutoff] = useState(() => Date.now() - 24 * 3600 * 1000);
  // Rating change today, summed from the user's rating events since the cutoff.
  const todayDelta = useMemo(() => {
    const evts = user?.ratingEvents || [];
    const d = evts.filter((e) => (e.at || 0) >= dayCutoff).reduce((n, e) => n + (e.delta || 0), 0);
    return Math.round(d);
  }, [user, dayCutoff]);

  // Most recent hand (shown with its two hole cards + result). Falls back to a
  // showcase hand until the player has played one.
  const lastHand = user?.lastHand || { name: 'Pocket Aces', won: true, amount: 180, cards: [{ rank: 'A', suit: '♥', red: true }, { rank: 'A', suit: '♠', red: false }] };

  // Count the rating up on mount, like the mockup's animated hero number.
  const [ratingNow, setRatingNow] = useState(targetRating);
  const rafRef = useRef();
  useEffect(() => {
    const from = 1000, to = targetRating, dur = 1200, t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      setRatingNow(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [targetRating]);

  // Players-online counter: real humans across the lobby, gently ticking.
  const humansOnline = lobby.reduce((n, r) => n + (r.humans || 0), 0);
  const [players, setPlayers] = useState(1284);
  useEffect(() => {
    const iv = setInterval(() => setPlayers((p) => Math.min(1499, Math.max(1150, p + (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 6))))), 2200);
    return () => clearInterval(iv);
  }, []);
  const playersDisplay = Math.max(players, humansOnline + 1);

  // ── pointer tilt on cards ──────────────────────────────────────────────────
  useEffect(() => {
    let last = null;
    const move = (e) => {
      const el = e.target?.closest?.('[data-tilt]');
      if (last && last !== el) last.style.transform = '';
      if (el) {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
        el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
        el.style.transform = `perspective(1000px) rotateX(${((0.5 - py) * 5).toFixed(2)}deg) rotateY(${((px - 0.5) * 5).toFixed(2)}deg) translateY(-4px)`;
      }
      last = el;
    };
    document.addEventListener('pointermove', move);
    return () => document.removeEventListener('pointermove', move);
  }, []);

  // ── keyboard shortcuts (R / C / N) ─────────────────────────────────────────
  useEffect(() => {
    const key = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      const k = (e.key || '').toLowerCase();
      if (k === 'r') startMatch('ranked');
      else if (k === 'c') startMatch('casual');
      else if (k === 'n') setCreateOpen(true);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goProfile = () => router.push('/profile');
  const goReview = () => router.push('/review');
  const doSignOut = async () => { setProfileOpen(false); await logout(); router.replace('/login'); };

  // ── derived: live-table cards from the real lobby ──────────────────────────
  const tables = lobby.map((r) => {
    const wild = r.variant?.wildRanks?.length > 0;
    const lane = r.rated ? (r.powers?.enabled ? 'solo' : 'ranked') : 'casual';
    const filled = r.seatsTaken || 0, max = r.maxSeats || 6;
    const c = laneColor(lane);
    const active = r.state === 'active' || r.state === 'playing';
    return {
      id: r.id, name: r.name,
      kind: r.rated ? 'RATED' : 'CASUAL',
      kindColor: r.rated ? '#34d399' : '#5b9dff',
      powers: !!r.powers?.enabled, wild,
      status: active ? 'ACTIVE' : 'LOBBY',
      statusColor: active ? '#34d399' : 'color-mix(in srgb, var(--color-text) 45%, transparent)',
      game: FORMAT_LABELS[r.format] || r.format,
      stakes: `${r.variant?.smallBlind ?? '—'}/${r.variant?.bigBlind ?? '—'}`,
      laneColor: c,
      seats: Array.from({ length: max }).map((_, i) => ({
        bg: i < filled ? c : 'color-mix(in srgb, var(--color-text) 12%, transparent)',
        glow: i < filled ? `0 0 8px color-mix(in srgb,${c} 55%,transparent)` : 'none',
      })),
      progressText: `${filled}/${max} · ${r.humans || 0}`,
    };
  });

  const rootStyle = {
    '--glow': '65',
    '--g0': th.g0, '--g1': th.g1, '--g2': th.g2, '--g3': th.g3,
    '--amb': th.amb, '--rim': th.rim, '--sf': th.sf,
  };
  const ring = (name, col) => (theme === name ? `0 0 0 2px var(--color-bg),0 0 0 4px ${col}` : 'none');

  return (
    <div className="sf" style={rootStyle}>
      {/* ── animated aurora + horizon + starfield background ── */}
      <div className="sf-bg">
        <div className="sf-bg__grad" />
        <div className="sf-bg__horizon" />
        <div className="sf-bg__rim" />
        <div className="sf-aur sf-aur--1" />
        <div className="sf-aur sf-aur--2" />
        <div className="sf-aur sf-aur--3" />
        {STARS.map((s, i) => <span key={i} className="sf-star" style={s} />)}
      </div>

      {/* ── header ── */}
      <header className="sf-header">
        <button className="sf-brand" onClick={() => router.push('/')}>
          <span className="sf-brand__mark">♠</span>
          <span className="sf-brand__name">Straight <span className="sf-accent">Flush</span></span>
        </button>
        <nav className="sf-nav">
          <button className="sf-navlink sf-navlink--active" onClick={() => router.push('/')}>Play</button>
          <button className="sf-navlink" onClick={goReview}>Review</button>
          <button className="sf-navlink" onClick={goProfile}>Profile</button>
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

      <main className="sf-main">
        {/* ── hero row ── */}
        <section className="sf-herorow">
          <div className="sf-hero">
            <span className="sf-hero__glow" />
            <div className="sf-hero__cards">
              <span className="sf-hero__cardglow" />
              <div className="sf-hcard sf-hcard--a"><span className="sf-hcard__tl">A<span>♠</span></span><span className="sf-hcard__br">♠</span></div>
              <div className="sf-hcard sf-hcard--k"><span className="sf-hcard__tl">K<span>♠</span></span><span className="sf-hcard__br">♠</span></div>
            </div>
            <span className="sf-livebadge"><span className="sf-livebadge__dot" />Live · Play-money</span>
            <h1 className="sf-hero__title">Your rating<br /><span className="sf-hero__title-em">is&nbsp;the&nbsp;stake.</span></h1>
            <p className="sf-hero__sub">Real-time multiplayer poker where skill is the only currency. Live video tables, earnable powers, and an AI coach that grades every decision. <span className="sf-accent sf-i">No money, ever.</span></p>
            <div className="sf-hero__cta">
              <button className="sf-cta sf-cta--green" onClick={() => startMatch('ranked')}>Play ranked <kbd>R</kbd></button>
              <button className="sf-cta sf-cta--blue" onClick={() => startMatch('casual')}>Casual <kbd>C</kbd></button>
            </div>
          </div>

          <div className="sf-statcard">
            <div className="sf-statcard__head">
              <span className="sf-statcard__avatar">{initials}</span>
              <div className="sf-statcard__id">
                <span className="sf-statcard__name">{displayName}</span>
                <span className="sf-statcard__sub"><span className="sf-onlinedot" />online</span>
              </div>
            </div>
            <div>
              <div className="sf-statcard__label">Glicko rating</div>
              <div className="sf-statcard__ratingrow">
                <span className="sf-statcard__rating">{ratingNow.toLocaleString()}</span>
                {todayDelta !== 0 && (
                  <span className={`sf-trend ${todayDelta > 0 ? 'sf-trend--up' : 'sf-trend--down'}`}>
                    {todayDelta > 0 ? '▲' : '▼'} {Math.abs(todayDelta)} today
                  </span>
                )}
              </div>
            </div>

            <div className="sf-statcard__divider" />
            <div className="sf-statrow">
              <div className="sf-statrow__num">{winStreak}</div>
              <div className="sf-statrow__cap">Win streak</div>
            </div>

            {lastHand && (
              <>
                <div className="sf-statcard__divider" />
                <div className="sf-lasthand">
                  <div className="sf-lasthand__cards">
                    {lastHand.cards.map((c, i) => (
                      <div key={i} className={`sf-minicard ${i === 0 ? 'sf-minicard--l' : 'sf-minicard--r'}`} style={{ color: c.red ? '#e5484d' : '#23232b' }}>
                        <span className="sf-minicard__tl">{c.rank}<span>{c.suit}</span></span>
                        <span className="sf-minicard__br">{c.suit}</span>
                      </div>
                    ))}
                  </div>
                  <div className="sf-lasthand__meta">
                    <div className="sf-lasthand__label">Last hand · {lastHand.name}</div>
                    <div className={`sf-lasthand__result ${lastHand.won ? 'sf-lasthand__result--won' : 'sf-lasthand__result--lost'}`}>
                      {lastHand.won ? `Won +${lastHand.amount}` : `Lost −${lastHand.amount}`}
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="sf-statcard__online"><span className="sf-onlinedot" /><b>{playersDisplay.toLocaleString()}</b> players online</div>
          </div>
        </section>

        {/* ── activity marquee ── */}
        <section className="sf-marquee">
          <div className="sf-marquee__track">
            {[...MARQUEE, ...MARQUEE].map((m, i) => (
              <span key={i} className="sf-marquee__item"><span className="sf-marquee__dot" style={{ color: m.c }}>◆</span>{m.t}</span>
            ))}
          </div>
        </section>

        {/* ── quick-play lanes ── */}
        <section className="sf-lanes">
          <LaneCard lane="ranked" icon="♠" title="Ranked Match" desc="Standardized NLHE. Your Glicko moves on decision quality — not the deck." cta="Find ranked table" onClick={() => startMatch('ranked')} delay=".05s" />
          <LaneCard lane="casual" icon="♦" title="Casual Match" desc="The anything-goes sandbox. Powers, wild fun, table chaos — zero rating risk." cta="Find casual table" onClick={() => startMatch('casual')} delay=".12s" />
          <LaneCard lane="solo" icon="♣" title="Create a table" desc="Host controls, presets, powers, live video — your rules, your room." cta="New table" onClick={() => setCreateOpen(true)} delay=".19s" />
        </section>

        {/* ── live tables ── */}
        <section>
          <div className="sf-sectionhead">
            <h2 className="sf-sectiontitle"><span className="sf-onlinedot" />Live Tables</h2>
            <span className="sf-sectionmeta">{tables.length} open{connected ? '' : ' · connecting…'}</span>
          </div>
          {tables.length === 0 ? (
            <div className="sf-empty">{connected ? 'No open tables — create one or find a match.' : 'Connecting to the game server…'}</div>
          ) : (
            <div className="sf-tables">
              {tables.map((t) => (
                <button key={t.id} data-tilt className="sf-table" style={{ '--lane': t.laneColor }} onClick={() => router.push(`/table/${t.id}`)}>
                  <div className="sf-table__top">
                    <div className="sf-table__badges">
                      <span className="sf-pill" style={{ '--pc': t.kindColor }}><span className="sf-pill__dot" />{t.kind}</span>
                      {t.powers && <span className="sf-pill sf-pill--power"><svg width="10" height="10" viewBox="0 0 24 24" fill="#a98bff"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>Powers</span>}
                      {t.wild && <span className="sf-pill sf-pill--wild">🃏 Wild</span>}
                    </div>
                    <span className="sf-table__status" style={{ color: t.statusColor }}>{t.status}</span>
                  </div>
                  <h4 className="sf-table__name">{t.name}</h4>
                  <div className="sf-table__meta">
                    <span><svg width="13" height="13" viewBox="0 0 24 24" fill="var(--color-accent)"><path d="M2.7 10.3a2.4 2.4 0 0 0 0 3.4l7.6 7.6a2.4 2.4 0 0 0 3.4 0l7.6-7.6a2.4 2.4 0 0 0 0-3.4L13.7 2.7a2.4 2.4 0 0 0-3.4 0Z" /></svg>{t.game}</span>
                    <span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--color-accent)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></svg>{t.stakes}</span>
                  </div>
                  <div className="sf-table__bottom">
                    <div className="sf-table__seats">{t.seats.map((s, i) => <span key={i} style={{ background: s.bg, boxShadow: s.glow }} />)}</div>
                    <span className="sf-table__count">{t.progressText}<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg></span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* ── floating dock ── */}
      <div className="sf-dock">
        <button className="sf-dockbtn sf-dockbtn--green" onClick={() => startMatch('ranked')}>♠ Ranked <kbd>R</kbd></button>
        <button className="sf-dockbtn sf-dockbtn--blue" onClick={() => startMatch('casual')}>♦ Casual <kbd>C</kbd></button>
        <span className="sf-dock__div" />
        <button className="sf-dockbtn sf-dockbtn--gold" onClick={() => setCreateOpen(true)}>+ New table <kbd>N</kbd></button>
      </div>

      {/* ── matchmaking overlay ── */}
      {mm && (
        <div className="sf-modal">
          <div className="sf-mm" style={{ '--lane': mm.mode === 'ranked' ? '#34d399' : '#5b9dff' }}>
            <div className="sf-mm__anim">
              {mm.stage !== 'found' ? (
                <>
                  <span className="sf-mm__ring" /><span className="sf-mm__ring" style={{ animationDelay: '.6s' }} /><span className="sf-mm__ring" style={{ animationDelay: '1.2s' }} />
                  <span className="sf-mm__core"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--lane)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="sf-spin"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg></span>
                </>
              ) : (
                <span className="sf-mm__check"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="var(--lane)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg></span>
              )}
            </div>
            <h3 className="sf-mm__title">{mm.stage === 'found' ? 'Seat secured' : 'Finding your table'}</h3>
            <p className="sf-mm__sub">{mm.stage === 'found' ? 'Buckle up — dealing you in…' : `Scanning the lobby for a fair ${mm.mode} match`}</p>
            <div className="sf-mm__stats">
              <div><div className="sf-mm__big">{(mm.elapsed * 0.3).toFixed(1)}s</div><div className="sf-mm__cap">elapsed</div></div>
              <div><div className="sf-mm__big">{mm.count}</div><div className="sf-mm__cap">players scanned</div></div>
            </div>
            <button className="sf-btn sf-btn--secondary sf-btn--block" onClick={cancelMatch}>Cancel search</button>
          </div>
        </div>
      )}

      {/* ── create-table modal ── */}
      {createOpen && <CreateModal onClose={() => setCreateOpen(false)} onCreate={createRoom} />}

      {(toast || localToast) && (
        <div className="sf-toast"><span className="sf-onlinedot" />{localToast || toast}</div>
      )}
    </div>
  );
}

// ── quick-play lane card ─────────────────────────────────────────────────────
function LaneCard({ lane, icon, title, desc, cta, onClick, delay }) {
  const c = laneColor(lane);
  return (
    <div data-tilt className="sf-lane" style={{ '--lane': c, animationDelay: delay }}>
      <div className="sf-lane__top" />
      <span className="sf-lane__icon">{icon}</span>
      <h3 className="sf-lane__title">{title}</h3>
      <p className="sf-lane__desc">{desc}</p>
      <button className="sf-lane__cta" onClick={onClick}>{cta}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg>
      </button>
    </div>
  );
}

// A labelled slider row with ◀ ▶ steppers, matching the "Table settings" mock.
function SettingSlider({ label, hint, value, min, max, step, onChange, format }) {
  const clamp = (v) => Math.min(max, Math.max(min, v));
  const pct = ((value - min) / (max - min)) * 100;
  // Change the value AND play a pitch-tracked tick: pitch rises as the value
  // climbs toward max and falls as it drops, so dragging feels like a scale.
  const changeWithSound = (next) => {
    const v = clamp(next);
    if (v === value) return;                    // no real change → no sound
    const pos = (v - min) / (max - min);        // 0..1 position → pitch
    playTick(pos, v > value ? 1 : -1);
    onChange(v);
  };
  return (
    <div className="sf-setting">
      <div className="sf-setting__row">
        <span className="sf-setting__label">{label}</span>
        <div className="sf-stepper">
          <button type="button" className="sf-stepper__arrow" aria-label={`Decrease ${label}`} onClick={() => changeWithSound(value - step)} disabled={value <= min}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
          </button>
          <span className="sf-stepper__value">{format ? format(value) : value}</span>
          <button type="button" className="sf-stepper__arrow" aria-label={`Increase ${label}`} onClick={() => changeWithSound(value + step)} disabled={value >= max}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>
          </button>
        </div>
      </div>
      <input
        className="sf-range"
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => changeWithSound(+e.target.value)}
        style={{ background: `linear-gradient(90deg, var(--color-accent) ${pct}%, color-mix(in srgb, var(--color-text) 14%, transparent) ${pct}%)` }}
      />
      {hint && <div className="sf-setting__hint">{hint}</div>}
    </div>
  );
}

// ── create-table modal (wired to the real createRoom) ────────────────────────
function CreateModal({ onClose, onCreate }) {
  const [name, setName] = useState('Midnight Rounders');
  const [game, setGame] = useState('nlhe');
  const [mode, setMode] = useState('ranked');
  const [powers, setPowers] = useState(true);

  // Draggable table settings. Small blind auto-tracks half the big blind.
  const [turnSeconds, setTurnSeconds] = useState(30);
  const [startingBank, setStartingBank] = useState(1000);
  const [bigBlind, setBigBlind] = useState(10);
  const smallBlind = Math.max(1, Math.floor(bigBlind / 2)); // auto: SB = BB / 2

  const submit = (e) => {
    e.preventDefault();
    // A player-created table always uses THEIR chosen settings (blinds, bank,
    // timer) — regardless of ranked/casual. Mode only toggles rating + powers.
    // (Rated tables here honor the host's blinds; they're a private custom room,
    // not the shared matchmaking pool.)
    const isRanked = mode === 'ranked';
    const allowed = !isRanked && powers ? ['godHand', 'peek', 'forceShow', 'timeSteal', 'blindSwap'] : [];
    onCreate({
      rated: isRanked,
      name: name || undefined,
      config: {
        format: game,
        turnSeconds,
        variant: { name: 'Standard', wildRanks: [], naturalBeatsWild: true, bettingStructure: 'no-limit', ante: 0, smallBlind, bigBlind, startingStack: startingBank },
        buyIn: { min: Math.min(startingBank, 100), max: startingBank * 4, startingStack: startingBank },
        powers: { enabled: allowed.length > 0, allowed },
        botFill: { enabled: true, count: 2, difficulty: 'medium' },
        av: { video: true, audio: true, chat: true },
      },
    });
    onClose();
  };

  return (
    <div className="sf-modal">
      <form className="sf-create" onSubmit={submit}>
        <div className="sf-create__head">
          <div><h3>Create a table</h3><p>You&apos;ll be seated as host.</p></div>
          <button type="button" className="sf-iconbtn" onClick={onClose}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg></button>
        </div>

        <div className="sf-field"><label>Table name</label><input className="sf-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Midnight Rounders" /></div>

        <div className="sf-create__two">
          <div className="sf-field"><label>Game</label>
            <select className="sf-input" value={game} onChange={(e) => setGame(e.target.value)}>
              <option value="nlhe">No-Limit Hold&apos;em</option>
              <option value="plo">Pot-Limit Omaha</option>
              <option value="short">Short Deck</option>
            </select>
          </div>
          <div className="sf-field"><label>Mode</label>
            <div className="sf-radios">
              <label className="sf-radio"><input type="radio" name="cmode" checked={mode === 'ranked'} onChange={() => setMode('ranked')} /><span className="sf-radio__dot" />Ranked</label>
              <label className="sf-radio"><input type="radio" name="cmode" checked={mode === 'casual'} onChange={() => setMode('casual')} /><span className="sf-radio__dot" />Casual</label>
            </div>
          </div>
        </div>

        {/* ── draggable table settings ── */}
        <div className="sf-settings">
          <SettingSlider label="Turn timer" hint="Time each player has to act on their turn." value={turnSeconds} min={10} max={120} step={5} onChange={setTurnSeconds} format={(v) => `${v}s`} />
          <SettingSlider label="Starting bank" hint="Chips each player buys in with." value={startingBank} min={200} max={10000} step={100} onChange={setStartingBank} format={(v) => `$${v.toLocaleString()}`} />
          <SettingSlider label="Big blind" hint="Minimum bet after the small blind is posted." value={bigBlind} min={2} max={500} step={2} onChange={setBigBlind} format={(v) => `$${v}`} />
          <div className="sf-setting sf-setting--readonly">
            <div className="sf-setting__row">
              <span className="sf-setting__label">Small blind</span>
              <span className="sf-setting__auto">${smallBlind}</span>
            </div>
            <div className="sf-setting__hint">Auto-set to half the big blind — rises with it.</div>
          </div>
        </div>

        {mode === 'ranked' ? (
          <div className="sf-note">Ranked tables count toward your Glicko rating. Powers are off so results stay comparable.</div>
        ) : (
          <div className="sf-toggle">
            <div><div className="sf-toggle__title">Powers</div><div className="sf-toggle__sub">Earnable table abilities</div></div>
            <button type="button" className="sf-toggle__btn" data-on={powers} onClick={() => setPowers((p) => !p)}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>{powers ? 'On' : 'Off'}
            </button>
          </div>
        )}
        <div className="sf-create__actions">
          <button type="button" className="sf-btn sf-btn--secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="sf-btn sf-btn--primary sf-btn--grow">Create &amp; sit down</button>
        </div>
      </form>
    </div>
  );
}

// ── static content: starfield + activity marquee ─────────────────────────────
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

const MARQUEE = [
  { c: '#34d399', t: 'Nova won a 1,750 pot' },
  { c: '#5b9dff', t: 'Vega raised to 400' },
  { c: '#a98bff', t: 'God-Hand Arena just opened' },
  { c: '#34d399', t: 'Orion hit a straight flush' },
  { c: '#d09a45', t: 'A new high score on the leaderboard' },
  { c: '#5b9dff', t: 'Casual Sandbox filling fast' },
];
