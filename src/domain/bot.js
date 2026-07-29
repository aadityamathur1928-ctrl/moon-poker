// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — heuristic bot (PRD §4.1 bot fill with difficulty tiers)
// Given the authoritative engine + a seat, decide an action. Uses hand strength
// (Monte-Carlo-lite via category), pot odds, and a difficulty-scaled aggression.
// ═══════════════════════════════════════════════════════════════════════════

import { evaluateBest } from './evaluator.js';

const DIFFICULTY = {
  easy:   { tightness: 0.55, aggression: 0.20, bluff: 0.08 },
  medium: { tightness: 0.42, aggression: 0.32, bluff: 0.12 },
  hard:   { tightness: 0.30, aggression: 0.45, bluff: 0.18 },
};

// Rough preflop hand strength (0..1) from two hole cards.
function preflopStrength(hole) {
  const [a, b] = hole;
  const hi = Math.max(a.rank, b.rank), lo = Math.min(a.rank, b.rank);
  const pair = a.rank === b.rank;
  const suited = a.suit === b.suit;
  const gap = hi - lo;
  let s = (hi + lo) / 28; // baseline from high cards
  if (pair) s = 0.5 + (hi / 14) * 0.5;
  else {
    if (suited) s += 0.08;
    if (gap === 1) s += 0.05;
    else if (gap <= 3) s += 0.02;
    if (hi === 14) s += 0.06;
  }
  return Math.max(0, Math.min(1, s));
}

// Postflop strength from made-hand category (0..1).
function postflopStrength(hole, board, wildRanks) {
  const ev = evaluateBest([...hole, ...board], wildRanks);
  if (ev.category < 0) return preflopStrength(hole) * 0.6;
  // category 0..9 → normalize; boost for strong made hands.
  return Math.min(1, 0.25 + ev.category / 9 * 0.9);
}

/**
 * @returns {{action:string, amount:number}}
 */
export function decideBotAction(engine, seat) {
  const s = engine.state;
  const p = engine.playerBySeat(seat);
  const cfg = DIFFICULTY[p.difficulty] || DIFFICULTY.medium;
  const board = s.board;
  const wildRanks = engine.wildRanks;

  const strength = board.length
    ? postflopStrength(p.hole, board, wildRanks)
    : preflopStrength(p.hole);

  const toCall = s.currentBet - p.bet;
  const pot = s.players.reduce((a, x) => a + x.committed, 0) + toCall;
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
  const r = mulberryish(seat, s.handNo, board.length);

  // Facing no bet: check or bet.
  if (toCall === 0) {
    if (strength > 0.55 && r < cfg.aggression + strength * 0.4) {
      const size = Math.round((pot * (0.5 + r * 0.5)) / 10) * 10;
      return { action: 'bet', amount: Math.max(s.currentBet + s.minRaise, size) };
    }
    if (strength < 0.3 && r < cfg.bluff) {
      const size = Math.round(pot * 0.5 / 10) * 10;
      return { action: 'bet', amount: Math.max(s.currentBet + s.minRaise, size) };
    }
    return { action: 'check', amount: 0 };
  }

  // Facing a bet: fold / call / raise using strength vs pot odds.
  const equityEdge = strength - potOdds;
  if (equityEdge < -cfg.tightness && r > cfg.bluff) {
    return { action: 'fold', amount: 0 };
  }
  if (strength > 0.72 && r < cfg.aggression) {
    const size = Math.round((s.currentBet + pot * (0.6 + r * 0.4)) / 10) * 10;
    if (size >= p.bet + p.stack) return { action: 'allin', amount: 0 };
    return { action: 'raise', amount: size };
  }
  if (toCall >= p.stack) {
    // Only call all-in with real equity.
    return strength > 0.5 ? { action: 'call', amount: 0 } : { action: 'fold', amount: 0 };
  }
  return { action: 'call', amount: 0 };
}

// Deterministic-ish pseudo-random so bots feel varied without Math.random churn.
function mulberryish(a, b, c) {
  let t = (a * 374761393 + b * 668265263 + c * 2246822519) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function botThinkMs(difficulty) {
  const base = difficulty === 'hard' ? 900 : difficulty === 'easy' ? 1600 : 1200;
  return base + Math.random() * 1200;
}
