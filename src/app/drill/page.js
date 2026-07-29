'use client';

// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — Solo Drill / Puzzle mode (PRD §4.10, §8.5).
// "chess.com Tactics for poker": solver-generated spots that move your Puzzle
// Rating with zero liquidity — works day-one with no other players.
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { getIdentity } from '../../lib/identity';
import Card from '../../components/table/Card';
import './drill.css';

// The API sends display labels ("A♠", "10♥") in puzzle.hole/board — the raw
// codes are stripped server-side. Convert a label into a Card code.
const SUIT_CODE = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' };
function labelToCode(label) {
  if (!label) return null;
  const suit = label.slice(-1);
  const rank = label.slice(0, -1);
  return `card_${rank}${SUIT_CODE[suit] || 'S'}`;
}

const ACTION_TONE = { fold: 'btn-red', call: 'btn-accent', raise: 'btn-primary', check: 'btn-green', bet: 'btn-primary' };
const OUTCOME = {
  correct: { cls: 'is-correct', label: 'Correct', icon: '✓' },
  close: { cls: 'is-close', label: 'Close', icon: '≈' },
  wrong: { cls: 'is-wrong', label: 'Not quite', icon: '✕' },
};

const pct = (x) => `${Math.round((x || 0) * 100)}%`;

export default function Drill() {
  const [identity, setIdentity] = useState(null);
  const [puzzle, setPuzzle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [answering, setAnswering] = useState(false);
  const [result, setResult] = useState(null);
  const [profile, setProfile] = useState(null);
  const [streak, setStreak] = useState(0);
  const [solved, setSolved] = useState(0);

  // Resolve identity once (localStorage — client only).
  useEffect(() => { setIdentity(getIdentity()); }, []);

  const loadProfile = useCallback(async (id) => {
    if (!id) return;
    try {
      const res = await fetch(`/api/profile?userId=${encodeURIComponent(id.userId)}&name=${encodeURIComponent(id.name)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.profile) setProfile(data.profile);
    } catch { /* non-fatal — rating just won't refresh */ }
  }, []);

  const loadPuzzle = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/puzzle'); // no seed → fresh random spot
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data.puzzle) throw new Error('malformed response');
      setPuzzle(data.puzzle);
    } catch (e) {
      setError('Could not load a puzzle. Check your connection and try again.');
      setPuzzle(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // First puzzle + rating, once we have an identity.
  useEffect(() => {
    if (!identity) return;
    loadPuzzle();
    loadProfile(identity);
  }, [identity, loadPuzzle, loadProfile]);

  const answer = async (chosen) => {
    if (!puzzle || !identity || answering || result) return;
    setAnswering(true);
    setError(null);
    try {
      const res = await fetch('/api/puzzle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: identity.userId, name: identity.name, puzzleId: puzzle.id, chosen }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setResult({ ...data, chosen });
      setSolved((n) => n + 1);
      setStreak((s) => (data.correct ? s + 1 : 0));
      loadProfile(identity); // refresh Puzzle Rating after grading
    } catch (e) {
      setError('Could not grade your answer. Try again.');
    } finally {
      setAnswering(false);
    }
  };

  const rating = profile ? Math.round(profile.puzzleRating.rating) : '—';
  const outcome = result ? OUTCOME[result.correct ? 'correct' : result.close ? 'close' : 'wrong'] : null;

  return (
    <main className="mp-page">
      {/* ── Hero ── */}
      <section className="mp-hero">
        <div>
          <h1 className="mp-h1">Drill <span className="grad">Mode</span></h1>
          <p className="mp-sub">
            Solver-generated decision spots — chess.com Tactics, for poker. Every answer moves your
            <b> Puzzle Rating</b> with zero liquidity needed: no buy-in, no waiting for a table.
          </p>
          <p className="drill-coldstart faint">
            🌙 Works day-one with <b>no other players</b> — just you against the solver.
          </p>
        </div>
        <Link href="/" className="btn btn-ghost">← Lobby</Link>
      </section>

      {/* ── Top stats ── */}
      <div className="mp-grid cols-3 drill-stats">
        <div className="stat">
          <div className="k">Puzzle Rating</div>
          <div className="v grad">{rating}</div>
        </div>
        <div className="stat">
          <div className="k">Streak</div>
          <div className="v">{streak}<span className="drill-stat-unit"> in a row</span></div>
        </div>
        <div className="stat">
          <div className="k">Solved this session</div>
          <div className="v">{solved}</div>
        </div>
      </div>

      {/* ── Puzzle card ── */}
      <div className="mp-card drill-board">
        {loading ? (
          <div className="drill-empty muted"><span className="spin drill-spinner" /> Dealing a spot…</div>
        ) : error && !puzzle ? (
          <div className="drill-empty">
            <div className="drill-empty__msg">{error}</div>
            <button className="btn btn-primary" onClick={loadPuzzle}>Try again</button>
          </div>
        ) : puzzle ? (
          <>
            <div className="row wrap drill-badges">
              <span className="badge badge-power">{puzzle.street}</span>
              <span className="badge badge-casual"><span className="dot" /> {puzzle.position}</span>
              <span className="badge badge-gold">🪙 Pot {puzzle.pot}</span>
              {puzzle.toCall > 0 && <span className="badge">To call {puzzle.toCall}</span>}
              <span className="spacer" />
              <span className="badge">Difficulty {puzzle.difficulty}/5</span>
            </div>

            <p className="drill-prompt">{puzzle.prompt}</p>

            <div className="drill-cards">
              <div className="drill-cards__group">
                <div className="drill-cards__label faint">Your hand</div>
                <div className="drill-hand">
                  {puzzle.hole.map((c, i) => <Card key={i} code={labelToCode(c)} size="lg" />)}
                </div>
              </div>
              <div className="drill-cards__group">
                <div className="drill-cards__label faint">Board</div>
                <div className="drill-hand">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Card key={i} code={puzzle.board[i] ? labelToCode(puzzle.board[i]) : null} size="md" />
                  ))}
                </div>
              </div>
            </div>

            {/* ── Actions ── */}
            {!result && (
              <div className="drill-actions">
                {puzzle.options.map((opt) => (
                  <button
                    key={opt}
                    className={`btn btn-lg ${ACTION_TONE[opt] || 'btn-ghost'} drill-action`}
                    onClick={() => answer(opt)}
                    disabled={answering}
                  >
                    {opt[0].toUpperCase() + opt.slice(1)}
                  </button>
                ))}
              </div>
            )}
            {answering && <div className="faint center drill-grading">Grading against the solver…</div>}
            {error && puzzle && <div className="drill-error center">{error}</div>}

            {/* ── Result ── */}
            {result && outcome && (
              <div className={`drill-result ${outcome.cls}`}>
                <div className="drill-result__head">
                  <span className="drill-result__icon">{outcome.icon}</span>
                  <div>
                    <div className="drill-result__verdict">{outcome.label}</div>
                    <div className="drill-result__sub muted">
                      You chose <b>{result.chosen}</b> · solver's best is <b>{result.solverBest}</b>
                    </div>
                  </div>
                  <span className="spacer" />
                  <span className="badge badge-gold">+{result.xp} XP</span>
                </div>

                <div className="drill-metrics">
                  <div className="drill-metric">
                    <div className="drill-metric__k faint">Equity</div>
                    <div className="drill-metric__v mono">{pct(result.equity)}</div>
                  </div>
                  <div className="drill-metric">
                    <div className="drill-metric__k faint">Pot odds</div>
                    <div className="drill-metric__v mono">{pct(result.potOdds)}</div>
                  </div>
                  <div className="drill-metric">
                    <div className="drill-metric__k faint">Puzzle Rating</div>
                    <div className="drill-metric__v mono">
                      {Math.round(result.before)} → {Math.round(result.after)}{' '}
                      <span className={result.ratingDelta >= 0 ? 'pos' : 'neg'}>
                        {result.ratingDelta >= 0 ? '▲' : '▼'}{Math.abs(Math.round(result.ratingDelta))}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="drill-explanation">{result.explanation}</p>

                <button className="btn btn-primary btn-lg btn-block" onClick={loadPuzzle}>Next puzzle →</button>
              </div>
            )}
          </>
        ) : null}
      </div>
    </main>
  );
}
