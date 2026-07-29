'use client';

// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — Profile / progression, restyled to the "Straight Flush" design
// system. Wears the shared SFShell (themed background + header) and renders its
// content in sf-*/pf-* glass cards: editable identity, XP + Rating hero, per-
// format rating pools, career stats, powers inventory, recent rating events,
// and the leaderboard. All data comes from /api/profile (real, server-backed).
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useState, useCallback } from 'react';
import { getIdentity, setDisplayName } from '../../lib/identity';
import { tierForRating, FORMAT_LABELS, FORMATS } from '../../domain/constants';
import SFShell from '../../components/SFShell';
import './profile.css';

const POWER_ICONS = { godHand: '🖐️', peek: '👁️', forceShow: '🔦', timeSteal: '⏱️', blindSwap: '🔄' };
const POWER_ORDER = ['godHand', 'peek', 'forceShow', 'timeSteal', 'blindSwap'];
const POWER_LABELS = { godHand: 'God Hand', peek: 'Peek', forceShow: 'Force Show', timeSteal: 'Time Steal', blindSwap: 'Blind Swap' };

const pct = (n) => `${Math.round((n || 0) * 100)}%`;
const num = (n) => (n || 0).toLocaleString();

export default function Profile() {
  return (
    <SFShell>
      <ProfileBody />
    </SFShell>
  );
}

function ProfileBody() {
  const [identity, setIdentity] = useState(null);
  const [profile, setProfile] = useState(null);

  // Leaderboard state
  const [lbKind, setLbKind] = useState('rating'); // 'xp' | 'rating' | 'puzzle'
  const [lbFormat, setLbFormat] = useState('nlhe');
  const [board, setBoard] = useState(null);

  // ── Load profile ────────────────────────────────────────────────────────────
  const loadProfile = useCallback(async (id) => {
    const res = await fetch(`/api/profile?userId=${encodeURIComponent(id.userId)}&name=${encodeURIComponent(id.name)}`);
    const data = await res.json();
    if (data.profile) setProfile(data.profile);
  }, []);

  useEffect(() => {
    const id = getIdentity();
    setIdentity(id);
    loadProfile(id);
  }, [loadProfile]);

  // ── Load leaderboard when the toggles change ─────────────────────────────────
  useEffect(() => {
    let stale = false;
    const params = new URLSearchParams({ leaderboard: lbKind });
    if (lbKind === 'rating') params.set('format', lbFormat);
    fetch(`/api/profile?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => { if (!stale) setBoard(d.leaderboard || []); });
    return () => { stale = true; };
  }, [lbKind, lbFormat]);

  const commitName = (raw) => {
    const name = raw.trim();
    if (!name || !identity || name === identity.name) return;
    const id = setDisplayName(name);
    setIdentity({ ...id });
    loadProfile(id);
  };

  if (!profile || !identity) {
    return (
      <div className="pf-loading">
        <div className="ring" />
        <div>Loading your progression…</div>
      </div>
    );
  }

  const initials = (profile.name || 'MP').slice(0, 2).toUpperCase();
  const levelPct = profile.levelNeed ? Math.min(100, (profile.levelInto / profile.levelNeed) * 100) : 0;
  const nlhe = profile.ratings?.nlhe || { rating: 1000, rd: 350, games: 0 };
  const nlheTier = tierForRating(nlhe.rating);
  const s = profile.stats || {};
  const winRate = s.handsPlayed ? s.handsWon / s.handsPlayed : 0;
  const events = (profile.ratingEvents || []).slice(0, 8);

  return (
    <>
      {/* 1 ── Identity header ─────────────────────────────────────────────────── */}
      <div className="pf-idcard">
        <div className="pf-avatar">{initials}</div>
        <div className="pf-id">
          <div className="pf-namerow">
            <input
              className="pf-name-input"
              defaultValue={profile.name}
              key={profile.name}
              aria-label="Display name"
              maxLength={24}
              onBlur={(e) => commitName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
            <span className="pf-tierpill">
              <span className="pf-tierpill__icon">{profile.tier?.icon}</span> {profile.tier?.name}
            </span>
            <span className="pf-levelpill">Level {profile.level}</span>
          </div>
          <div className="pf-meta">
            Playing since {new Date(profile.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short' })}
            {' · '}🪙 {num(profile.coinBalance)} coins
            {' · '}{num(s.handsPlayed)} hands played
          </div>
        </div>
      </div>

      {/* 2 ── Two-number hero (XP + Rating) ─────────────────────────────────────── */}
      <section className="pf-hero">
        <div className="pf-card pf-hero-card">
          <div className="pf-kicker">Experience · Growth</div>
          <div className="pf-hero-big pf-hero-big--xp">{num(profile.xp)} <span className="pf-hero-big__unit">XP</span></div>
          <div className="pf-bar"><div className="pf-bar__fill pf-bar__fill--xp" style={{ width: `${levelPct}%` }} /></div>
          <div className="pf-bar-legend">
            <span>Level {profile.level}</span>
            <span>{num(profile.levelInto)} / {num(profile.levelNeed)} to Level {profile.level + 1}</span>
          </div>
          <div className="pf-hero-note"><b>XP only goes up.</b> It rewards play and decision quality — a measure of the ground you’ve covered, never a punishment for a bad beat.</div>
        </div>

        <div className="pf-card pf-hero-card">
          <div className="pf-kicker">NLHE Rating · Skill</div>
          <div className="pf-hero-big pf-hero-big--rating">{Math.round(nlhe.rating)}</div>
          <div className="pf-hero-tierrow">
            <span className="pf-tierpill"><span className="pf-tierpill__icon">{nlheTier.icon}</span> {nlheTier.name}</span>
            <span className="pf-faint">{nlhe.rd > 150 ? 'provisional' : `±${Math.round(nlhe.rd)}`}</span>
          </div>
          <div className="pf-hero-note"><b>Rating goes up and down.</b> It’s your live skill-at-stake, graded by the solver — climbs with sharp play, dips with mistakes.</div>
        </div>
      </section>

      {/* 3 ── Per-format ratings ────────────────────────────────────────────────── */}
      <h2 className="pf-sectiontitle"><span className="sf-onlinedot" />Rating pools</h2>
      <div className="pf-grid pf-grid--4">
        {FORMATS.map((f) => {
          const r = profile.ratings?.[f] || { rating: 1000, rd: 350, games: 0 };
          const t = tierForRating(r.rating);
          return (
            <div key={f} className="pf-card pf-ratecard">
              <div className="pf-ratecard__top">
                <span className="pf-ratecard__icon">{t.icon}</span>
                <span className="pf-ratecard__fmt">{FORMAT_LABELS[f]}</span>
              </div>
              <div className="pf-ratecard__rating">{Math.round(r.rating)}</div>
              <div className="pf-ratecard__sub">
                <span>{t.name}</span>
                <span>{r.rd > 150 ? 'provisional' : `±${Math.round(r.rd)}`}</span>
                <span>{num(r.games)} games</span>
              </div>
            </div>
          );
        })}
        {(() => {
          const p = profile.puzzleRating || { rating: 1000, rd: 350, games: 0 };
          const t = tierForRating(p.rating);
          return (
            <div className="pf-card pf-ratecard">
              <div className="pf-ratecard__top">
                <span className="pf-ratecard__icon">🧩</span>
                <span className="pf-ratecard__fmt">Puzzle Rating</span>
              </div>
              <div className="pf-ratecard__rating">{Math.round(p.rating)}</div>
              <div className="pf-ratecard__sub">
                <span>{t.name}</span>
                <span>{p.rd > 150 ? 'provisional' : `±${Math.round(p.rd)}`}</span>
                <span>{num(p.games)} solved</span>
              </div>
            </div>
          );
        })()}
      </div>

      {/* 4 ── Stats grid ────────────────────────────────────────────────────────── */}
      <h2 className="pf-sectiontitle"><span className="sf-onlinedot" />Career stats</h2>
      <div className="pf-grid pf-grid--4">
        <Stat k="Hands played" v={num(s.handsPlayed)} />
        <Stat k="Win rate" v={pct(winRate)} accent />
        <Stat k="Showdowns" v={num(s.handsToShowdown)} />
        <Stat k="Avg decision quality" v={pct(s.avgDecisionQuality)} accent />
        <Stat k="Rated hands" v={num(s.ratedHands)} />
        <Stat k="Casual hands" v={num(s.casualHands)} />
        <Stat k="Puzzles solved" v={num(s.puzzlesSolved)} />
        <Stat k="Biggest pot" v={`🪙 ${num(s.biggestPot)}`} />
        <Stat k="Vs humans" v={num(s.vsHumanHands)} />
        <Stat k="Vs bots" v={num(s.vsBotHands)} />
        <Stat k="Reviews completed" v={num(s.reviewsCompleted)} />
        <Stat k="Show points" v={num(profile.showPoints)} />
      </div>

      {/* 5 ── Powers inventory ──────────────────────────────────────────────────── */}
      <h2 className="pf-sectiontitle"><span className="sf-onlinedot" />Powers inventory</h2>
      <div className="pf-powers">
        {POWER_ORDER.map((p) => (
          <div key={p} className="pf-power">
            <span className="pf-power__emoji">{POWER_ICONS[p]}</span>
            <span className="pf-power__meta">
              <span className="pf-power__lbl">{POWER_LABELS[p]}</span>
              <span className="pf-power__cnt">×{profile.powers?.[p] ?? 0}</span>
            </span>
          </div>
        ))}
      </div>

      {/* 6 & 7 ── Rating events + leaderboard ───────────────────────────────────── */}
      <div className="pf-grid pf-grid--2 pf-bottomgrid">
        {/* Recent rating events */}
        <div>
          <h2 className="pf-sectiontitle"><span className="sf-onlinedot" />Recent rating events</h2>
          <div className="pf-card pf-eventscard">
            {events.length === 0 ? (
              <div className="pf-emptyline">Play rated hands to build your rating.</div>
            ) : (
              <div className="pf-events">
                {events.map((ev, i) => {
                  const delta = ev.handDelta || 0;
                  const up = delta >= 0;
                  return (
                    <div className="pf-event" key={`${ev.handId}-${i}`}>
                      <span className={`pf-event__delta ${up ? 'pos' : 'neg'}`}>
                        {up ? '▲' : '▼'} {up ? '+' : ''}{delta}
                      </span>
                      <div className="pf-event__body">
                        <div className="pf-event__line">
                          <span className="pf-event__fmt">{FORMAT_LABELS[ev.format] || ev.format}</span>
                          <span className="pf-event__move">{Math.round(ev.before)} → {Math.round(ev.after)}</span>
                          {ev.before === ev.after && <span className="pf-tag pf-tag--casual">casual</span>}
                        </div>
                        {ev.ending && <div className="pf-event__ending">{ev.ending}</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Leaderboard */}
        <div>
          <h2 className="pf-sectiontitle"><span className="sf-onlinedot" />Leaderboard</h2>
          <div className="pf-card pf-lbcard">
            <div className="pf-lb-controls">
              <div className="pf-seg">
                <button className={lbKind === 'xp' ? 'active' : ''} onClick={() => setLbKind('xp')}>XP</button>
                <button className={lbKind === 'rating' ? 'active' : ''} onClick={() => setLbKind('rating')}>Rating</button>
                <button className={lbKind === 'puzzle' ? 'active' : ''} onClick={() => setLbKind('puzzle')}>Puzzle</button>
              </div>
              {lbKind === 'rating' && (
                <div className="pf-seg">
                  {FORMATS.map((f) => (
                    <button key={f} className={lbFormat === f ? 'active' : ''} onClick={() => setLbFormat(f)}>
                      {f === 'nlhe' ? 'NLHE' : f === 'wild' ? 'Wild' : 'Tourney'}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {board === null ? (
              <div className="pf-emptyline">Loading board…</div>
            ) : board.length === 0 ? (
              <div className="pf-emptyline">No ranked players yet — be the first.</div>
            ) : (
              <div className="pf-lb">
                {board.map((row) => {
                  const me = row.userId === identity.userId;
                  return (
                    <div className={`pf-lb__row ${me ? 'me' : ''}`} key={row.userId}>
                      <span className={`pf-lb__rank ${row.rank <= 3 ? 'top' : ''}`}>{row.rank}</span>
                      <span className="pf-lb__tier" title={row.tier?.name}>{row.tier?.icon}</span>
                      <span className="pf-lb__name">
                        {row.name}
                        {me && <span className="pf-youtag">you</span>}
                      </span>
                      <span className="pf-lb__games">
                        {num(row.games)} {lbKind === 'xp' ? 'hands' : lbKind === 'puzzle' ? 'solved' : 'games'}
                      </span>
                      <span className="pf-lb__val">{num(row.value)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function Stat({ k, v, accent }) {
  return (
    <div className="pf-stat">
      <div className="pf-stat__k">{k}</div>
      <div className={`pf-stat__v ${accent ? 'pf-stat__v--accent' : ''}`}>{v}</div>
    </div>
  );
}
