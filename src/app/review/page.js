'use client';

// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — Review / Debrief + AI coach (PRD §4.9), restyled to the
// "Straight Flush" design system. Wears the shared SFShell (themed background +
// header) and renders its content in sf-* glass cards. "The LLM judges, the
// solver calculates." Walks every graded hand (process deltas + earned outcome)
// and aggregates recurring leaks into an overall coach report. XP is earned by
// RESOLVING a spot (demonstrating understanding), never by opening the coach.
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { getIdentity } from '../../lib/identity';
import { FORMAT_LABELS } from '../../domain/constants';
import SFShell from '../../components/SFShell';
import './review.css';

const pct = (n) => `${Math.round((n || 0) * 100)}%`;

// Map a leaky action into a human-readable leak name (PRD §4.9).
const LEAK_LABELS = {
  call: 'Loose calls',
  bet: 'Over-aggression',
  raise: 'Over-aggression',
  fold: 'Folding too much',
  check: 'Passive checking',
};
const LEAK_TIPS = {
  call: 'Tighten up the range you continue with — pay to see cards only when the price is right.',
  bet: 'Pick better spots to fire; leaking chips into strong ranges is expensive.',
  raise: 'Pick better spots to fire; leaking chips into strong ranges is expensive.',
  fold: 'You may be surrendering equity — defend the right hands and don’t over-fold to pressure.',
  check: 'Missing value — bet your strong hands for value instead of checking them.',
};

export default function Review() {
  return (
    <SFShell>
      <ReviewBody />
    </SFShell>
  );
}

function ReviewBody() {
  const [identity, setIdentity] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  // Hand-card expand/collapse state (a Set of expanded handIds by index-key).
  const [openHands, setOpenHands] = useState(() => new Set());

  // "Earn XP by resolving" loop — client-only demo (no API call, PRD §4.9).
  const [resolved, setResolved] = useState(() => new Set());
  const [xpEarned, setXpEarned] = useState(0);

  // AI coaching summary (the overall review — routes through /api/buddy).
  const [coachText, setCoachText] = useState('');
  const [coachLoading, setCoachLoading] = useState(false);

  // ── Load graded history ─────────────────────────────────────────────────────
  const loadProfile = useCallback(async (id) => {
    const res = await fetch(`/api/profile?userId=${encodeURIComponent(id.userId)}&name=${encodeURIComponent(id.name)}`);
    const data = await res.json();
    if (data.profile) setProfile(data.profile);
    setLoading(false);
  }, []);

  useEffect(() => {
    const id = getIdentity();
    setIdentity(id);
    loadProfile(id);
  }, [loadProfile]);

  const events = profile?.ratingEvents || [];
  const grades = profile?.grades || [];
  const stats = profile?.stats || {};

  // ── Coach report aggregates (computed client-side, PRD §4.9) ────────────────
  const report = buildCoachReport(grades, events, stats);

  const askCoach = useCallback(async () => {
    setCoachLoading(true);
    setCoachText('');
    const leak = report.topLeak;
    const prompt = `Here's a summary of my leaks: my average decision quality is ${report.avgQualityPct}%, ` +
      `and my most -EV action was "${leak ? leak.action : 'n/a'}" (${leak ? leak.label : 'n/a'}) with a total loss of ${report.worstLoss} EV. ` +
      `Give me 3 concrete things to work on.`;
    try {
      const res = await fetch('/api/buddy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: prompt, type: 'strategy', persona: 'coach', rated: false }),
      });
      const data = await res.json();
      setCoachText(data.text || 'The coach is quiet right now — try again in a moment.');
    } catch {
      setCoachText('Couldn’t reach the coach right now — try again in a moment.');
    } finally {
      setCoachLoading(false);
    }
  }, [report.avgQualityPct, report.worstLoss, report.topLeak]);

  const toggleHand = (key) => {
    setOpenHands((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const resolveSpot = (key) => {
    setResolved((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      setXpEarned((x) => x + 15);
      return next;
    });
  };

  // ── Loading ─────────────────────────────────────────────────────────────────
  if (loading || !identity) {
    return (
      <div className="rv-loading">
        <div className="ring" />
        <div>Grading your history…</div>
      </div>
    );
  }

  const shown = events.slice(0, 15);
  const hasHistory = shown.length > 0 || grades.length > 0;

  return (
    <>
      {/* 1 ── Hero ───────────────────────────────────────────────────────────── */}
      <section className="rv-hero">
        <div className="rv-hero__lead">
          <span className="sf-livebadge"><span className="sf-livebadge__dot" />AI coach · Debrief</span>
          <h1 className="rv-title">Review <span className="rv-title-em">&amp; Debrief</span></h1>
          <p className="rv-sub">
            Your AI coach grades the <b>decisions you made</b> — not the luck of the cards. Every hand is a two-layer
            debrief: the quality of your process, then the outcome you earned. You bank XP by <b>resolving spots</b> —
            demonstrating you understand the fix — never just by opening the coach.
          </p>
        </div>
        <div className="rv-xpchip">
          <span className="rv-xpchip__k">XP earned this review</span>
          <span className="rv-xpchip__v">+{xpEarned}</span>
          <span className="rv-xpchip__sub">{resolved.size} spot{resolved.size === 1 ? '' : 's'} resolved</span>
        </div>
      </section>

      {!hasHistory ? (
        // 4 ── Empty state ─────────────────────────────────────────────────────
        <div className="rv-card rv-empty">
          <div className="rv-empty__icon">🃏</div>
          <div className="rv-empty__title">No graded hands yet</div>
          <p className="rv-empty__body">
            Play a rated hand and the coach will debrief every decision here — with per-move reasoning and an earned outcome.
            Or sharpen up with solver puzzles in Drill mode.
          </p>
          <div className="rv-empty__cta">
            <Link href="/" className="sf-btn sf-btn--primary">Play a rated hand →</Link>
            <Link href="/drill" className="sf-btn sf-btn--ghost">Try Drill mode</Link>
          </div>
        </div>
      ) : (
        <>
          {/* 2 ── Coach Report summary card ─────────────────────────────────── */}
          <div className="rv-card rv-report">
            <div className="rv-report__grid">
              <div className="rv-report__lead">
                <div className="rv-kicker">Coach Report</div>
                <div className="rv-report__big">{report.avgQualityPct}<span className="rv-report__pct">%</span></div>
                <div className="rv-report__biglabel">average decision quality</div>
              </div>

              <div className="rv-report__counts">
                <div className="rv-count">
                  <span className="rv-count__v pos">+{report.plusMoves}</span>
                  <span className="rv-count__k">sharp moves</span>
                </div>
                <div className="rv-count">
                  <span className="rv-count__v neg">−{report.minusMoves}</span>
                  <span className="rv-count__k">leaked moves</span>
                </div>
                <div className="rv-count">
                  <span className="rv-count__v">{report.gradedHands}</span>
                  <span className="rv-count__k">hands graded</span>
                </div>
              </div>
            </div>

            <div className="rv-report__focus">
              <div className="rv-report__focus-title">Focus areas</div>
              <div className="rv-chips">
                {report.focus.length === 0 ? (
                  <span className="rv-chip rv-chip--good">✓ No recurring leaks — clean, disciplined play.</span>
                ) : (
                  report.focus.map((f) => (
                    <span key={f.action} className="rv-chip" title={f.tip}>
                      <span className="rv-chip__dot" /> {f.label}
                      <span className="rv-chip__meta">{f.count}× · {f.loss} EV</span>
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="rv-report__coach">
              <button className="sf-btn sf-btn--primary" onClick={askCoach} disabled={coachLoading}>
                {coachLoading ? 'Thinking…' : coachText ? 'Ask again' : 'Get AI coaching summary'}
              </button>
              {coachLoading && (
                <div className="rv-coach-out rv-coach-out--loading">The coach is reading your leaks<span className="rv-dots">…</span></div>
              )}
              {!coachLoading && coachText && (
                <div className="rv-coach-out">
                  <span className="rv-coach-out__mark">💬</span>
                  <p>{coachText}</p>
                </div>
              )}
              {!coachLoading && !coachText && (
                <div className="rv-report__coachhint">
                  The overall review — the coach reads your aggregated leaks and hands back 3 concrete things to work on.
                </div>
              )}
            </div>
          </div>

          {/* 3 ── Hand-by-hand debrief ──────────────────────────────────────── */}
          <h2 className="rv-sectiontitle"><span className="sf-onlinedot" />Hand-by-hand debrief</h2>
          <div className="rv-hands">
            {shown.map((ev, i) => {
              const key = `${ev.handId}-${i}`;
              const open = openHands.has(key);
              const isResolved = resolved.has(key);
              return (
                <HandCard
                  key={key}
                  ev={ev}
                  open={open}
                  resolved={isResolved}
                  onToggle={() => toggleHand(key)}
                  onResolve={() => resolveSpot(key)}
                />
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

// ── One collapsible hand card ─────────────────────────────────────────────────
function HandCard({ ev, open, resolved, onToggle, onResolve }) {
  const delta = ev.handDelta || 0;
  const up = delta >= 0;
  const heuristic = ev.confidence === 'heuristic';
  const moves = ev.moveDeltas || [];
  const handNo = shortHandId(ev.handId);

  return (
    <div className={`rv-hand ${open ? 'open' : ''}`}>
      <button className="rv-hand__head" onClick={onToggle} aria-expanded={open}>
        <span className="rv-hand__no">#{handNo}</span>
        <span className={`rv-tag ${ev.format === 'nlhe' ? 'rv-tag--rated' : 'rv-tag--casual'}`}>
          {FORMAT_LABELS[ev.format] || ev.format}
        </span>
        <span className={`rv-hand__delta ${up ? 'pos' : 'neg'}`}>
          {up ? '▲' : '▼'} {up ? '+' : ''}{delta}
        </span>
        <span className="rv-hand__rating">{Math.round(ev.before)} → {Math.round(ev.after)}</span>
        <span className={`rv-tag ${heuristic ? 'rv-tag--gold' : 'rv-tag--rated'} rv-hand__conf`} title={heuristic ? 'Lighter, fuzzier signal (PRD §8.5)' : 'Solver-confident grade'}>
          {heuristic ? 'heuristic' : 'solver'}
        </span>
        <span className="rv-spacer" />
        <span className="rv-hand__caret" aria-hidden>▾</span>
      </button>

      <div className="rv-hand__ending">{ev.ending}</div>

      <div className="rv-hand__body" style={{ maxHeight: open ? 1400 : 0 }}>
        <div className="rv-hand__inner">
          {/* Layer 1 — process: per-move graded deltas */}
          <div className="rv-layer">
            <div className="rv-layer__head">
              <span className="rv-layer__num">1</span>
              <span className="rv-layer__title">Process — how you played it</span>
            </div>
            <div className="rv-moves">
              {moves.length === 0 ? (
                <div className="rv-muted">No graded moves for this hand.</div>
              ) : (
                moves.map((m, j) => {
                  const mUp = (m.delta || 0) >= 0;
                  return (
                    <div className="rv-move" key={j}>
                      <span className={`rv-move__delta ${mUp ? 'pos' : 'neg'}`}>
                        {mUp ? '+' : ''}{m.delta}
                      </span>
                      <div className="rv-move__body">
                        <div className="rv-move__line">
                          <span className="rv-move__street">{m.street}</span>
                          <span className="rv-move__action">{m.action}</span>
                          {m.evLoss > 0 && <span className="rv-move__ev neg">−{m.evLoss} EV</span>}
                        </div>
                        <div className="rv-move__why">{m.reasoning}</div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Layer 2 — earned outcome */}
          <div className="rv-layer rv-layer--outcome">
            <div className="rv-layer__head">
              <span className="rv-layer__num">2</span>
              <span className="rv-layer__title">Outcome — what you earned</span>
            </div>
            <div className="rv-outcome">
              <div className="rv-outcome__term">
                <span className="rv-outcome__k">Result term</span>
                <span className={`rv-outcome__v ${(ev.resultTerm || 0) >= 0 ? 'pos' : 'neg'}`}>
                  {(ev.resultTerm || 0) >= 0 ? '+' : ''}{ev.resultTerm}
                </span>
              </div>
              <div className="rv-outcome__earned">
                <span className="rv-outcome__k">Earned</span>
                <div className="rv-earnbar"><div className="rv-earnbar__fill" style={{ width: pct(ev.earnedFactor) }} /></div>
                <span className="rv-outcome__pctv">{pct(ev.earnedFactor)} earned</span>
              </div>
            </div>
            <div className="rv-outcome__note">
              Your rating change blends the two: <b className="rv-outcome__hd">{up ? '+' : ''}{delta}</b> = process deltas + the outcome you actually earned.
            </div>
          </div>

          {/* Resolve loop */}
          <div className="rv-resolve">
            {resolved ? (
              <span className="rv-resolve__done pos">+15 XP · understanding demonstrated ✓</span>
            ) : (
              <button className="sf-btn sf-btn--green sf-btn--sm" onClick={onResolve}>Resolve this spot ✓</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Aggregate the grades into a coach report ──────────────────────────────────
function buildCoachReport(grades, events, stats) {
  // Prefer the flat grades list; fall back to flattening ratingEvents' moveDeltas.
  let moves = grades.map((g) => ({ action: g.action, delta: g.delta, evLoss: g.evLoss, quality: g.quality }));
  if (moves.length === 0) {
    moves = events.flatMap((ev) => (ev.moveDeltas || []).map((m) => ({ action: m.action, delta: m.delta, evLoss: m.evLoss })));
  }

  const plusMoves = moves.filter((m) => (m.delta || 0) > 0).length;
  const minusMoves = moves.filter((m) => (m.delta || 0) < 0).length;

  // Average quality: prefer the server's rolling stat, else average from grades.
  let avgQuality = stats.avgDecisionQuality;
  if (typeof avgQuality !== 'number') {
    const q = grades.filter((g) => typeof g.quality === 'number');
    avgQuality = q.length ? q.reduce((a, g) => a + g.quality, 0) / q.length : 0;
  }

  // Group negative-delta moves by action, sum their EV loss → recurring leaks.
  const byAction = {};
  for (const m of moves) {
    if ((m.delta || 0) >= 0) continue;
    const a = m.action;
    if (!byAction[a]) byAction[a] = { action: a, count: 0, loss: 0 };
    byAction[a].count += 1;
    byAction[a].loss += m.evLoss || 0;
  }
  const focus = Object.values(byAction)
    .map((f) => ({
      ...f,
      label: LEAK_LABELS[f.action] || `${cap(f.action)} mistakes`,
      tip: LEAK_TIPS[f.action] || 'Review these spots with the coach.',
    }))
    .sort((a, b) => b.loss - a.loss || b.count - a.count)
    .slice(0, 3);

  const topLeak = focus[0] || null;

  return {
    avgQualityPct: Math.round((avgQuality || 0) * 100),
    plusMoves,
    minusMoves,
    gradedHands: events.length,
    focus,
    topLeak,
    worstLoss: topLeak ? topLeak.loss : 0,
  };
}

// Hand ids can be long ("hand_ab12cd..."); show a compact tail.
function shortHandId(id) {
  if (!id) return '—';
  const s = String(id).replace(/^hand[_-]?/i, '');
  return s.length > 6 ? s.slice(-6) : s;
}

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
