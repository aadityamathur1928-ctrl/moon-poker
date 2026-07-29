// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — rating & XP math (PRD §8.1, §8.3, §8.5)
// Glicko-2 per format + the two-layer per-hand model:
//   handRatingΔ = Σ(per-move quality deltas) + resultTerm(earned) × opponentWeight
// The LLM sets the FINAL deltas (grader route); this module provides the solver
// magnitudes + the Glicko update and the XP formula.
// ═══════════════════════════════════════════════════════════════════════════

import { XP_FLOOR_WEIGHT, XP_QUALITY_WEIGHT } from './constants.js';

export function newRatingState(rating = 1000) {
  return { rating, rd: 350, vol: 0.06, games: 0 };
}

// ── Glicko-2 (Glickman) ─────────────────────────────────────────────────────
const SCALE = 173.7178;
const TAU = 0.5;

function g(phi) { return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI)); }
function E(mu, muj, phij) { return 1 / (1 + Math.exp(-g(phij) * (mu - muj))); }

/**
 * Update a Glicko-2 state against opponents.
 * @param {object} state {rating, rd, vol, games}
 * @param {Array<{rating,rd,score}>} results score ∈ [0,1]
 */
export function glickoUpdate(state, results) {
  const mu = (state.rating - 1500) / SCALE;
  const phi = state.rd / SCALE;
  const sigma = state.vol;

  if (!results.length) {
    // No games: RD grows toward the max.
    const phiStar = Math.min(Math.sqrt(phi * phi + sigma * sigma), 350 / SCALE);
    return { rating: state.rating, rd: phiStar * SCALE, vol: sigma, games: state.games };
  }

  const opps = results.map((r) => ({ muj: (r.rating - 1500) / SCALE, phij: r.rd / SCALE, s: r.score }));
  let vInv = 0, delta = 0;
  for (const o of opps) {
    const e = E(mu, o.muj, o.phij);
    vInv += g(o.phij) ** 2 * e * (1 - e);
    delta += g(o.phij) * (o.s - e);
  }
  const v = 1 / vInv;
  const Delta = v * delta;

  // Volatility iteration.
  const a = Math.log(sigma * sigma);
  const f = (x) => {
    const ex = Math.exp(x);
    const num = ex * (Delta * Delta - phi * phi - v - ex);
    const den = 2 * (phi * phi + v + ex) ** 2;
    return num / den - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B;
  if (Delta * Delta > phi * phi + v) B = Math.log(Delta * Delta - phi * phi - v);
  else { let k = 1; while (f(a - k * TAU) < 0) k++; B = a - k * TAU; }
  let fA = f(A), fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB < 0) { A = B; fA = fB; } else fA /= 2;
    B = C; fB = fC;
  }
  const newSigma = Math.exp(A / 2);

  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * delta;

  return {
    rating: Math.round(newMu * SCALE + 1500),
    rd: Math.max(30, Math.round(newPhi * SCALE)),
    vol: newSigma,
    games: state.games + 1,
  };
}

// ── The two-layer per-hand model (PRD §8.3) ─────────────────────────────────
// Solver magnitude for a per-move quality delta given EV loss (chips) & pot.
export function moveDeltaFromEvLoss(evLoss, potSize, quality) {
  // quality ∈ [0,1]; evLoss ≥ 0 chips lost vs best. Small, bounded deltas.
  const q = typeof quality === 'number' ? quality : 1 - Math.min(1, evLoss / Math.max(1, potSize));
  const magnitude = 2 + Math.min(6, (evLoss / Math.max(20, potSize)) * 12);
  return q >= 0.8 ? +Math.round(magnitude * 0.7)
       : q >= 0.55 ? +Math.round(magnitude * 0.2)
       : -Math.round(magnitude * (1 - q));
}

/**
 * Result term (PRD §8.3 Layer 2): earned-weighted.
 * favorite pays ~full, suck-out pays little.
 */
export function resultTerm(won, earnedFactor, opponentWeight = 1) {
  const base = won ? 6 : -4;
  const scaled = won ? base * earnedFactor : base * (1.2 - earnedFactor * 0.6);
  return Math.round(scaled * opponentWeight);
}

/**
 * Convert a hand's raw rating Δ into an approximate Glicko "score" [0,1]
 * so it feeds the per-format Glicko update.
 */
export function handToGlickoScore(handDelta) {
  // Map ±25 chip-rating-delta range → 0..1 around 0.5.
  return Math.max(0, Math.min(1, 0.5 + handDelta / 50));
}

// ── XP (PRD §8.1) ────────────────────────────────────────────────────────────
export function xpForHand(base, qualityScore) {
  const floorXp = Math.round(XP_FLOOR_WEIGHT * base);
  const qualityXp = Math.round(XP_QUALITY_WEIGHT * base * Math.max(0, Math.min(1, qualityScore)));
  return { floorXp, qualityXp, amount: floorXp + qualityXp, base, qualityScore };
}

export function levelForXp(xp) {
  // Gentle curve: each level costs ~15% more.
  let level = 1, need = 100, total = 0;
  while (total + need <= xp) { total += need; level++; need = Math.round(need * 1.15); }
  return { level, intoLevel: xp - total, forNext: need };
}
