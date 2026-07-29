// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — async Quality Grader (PRD §5, §8.3, §9)
// "LLM judges, solver calculates." The solver (heuristics here) computes EV
// magnitudes + the earned/underdog split; the LLM (Azure gpt-5) reads those
// numbers, sets the FINAL graded deltas, and writes per-move reasoning.
// The LLM never does the arithmetic itself. Falls back to pure heuristics with
// no key. Emits DecisionGrades → XP + Rating updates to the store.
// ═══════════════════════════════════════════════════════════════════════════

import { parseCardCode, evaluateBest } from '../src/domain/evaluator.js';
import {
  glickoUpdate, moveDeltaFromEvLoss, resultTerm, handToGlickoScore,
  xpForHand, levelForXp,
} from '../src/domain/rating.js';
import { updateUser } from './store.js';
import { azureChat } from './azure.js';

// Solver-lite: score each human action in the hand as a per-move quality delta.
function solverAnalyze(history) {
  const wildRanks = history.configSnapshot.variant?.wildRanks || [];
  const board = history.board.map(parseCardCode);
  const perPlayer = {};

  for (const p of history.players) {
    if (p.isBot) continue;
    perPlayer[p.seat] = { seat: p.seat, name: p.name, moves: [], hole: p.hole };
  }

  // Approximate pot growth across streets.
  let runningPot = 0;
  const streetOrder = { preflop: 0, flop: 3, turn: 4, river: 5 };
  for (const a of history.actions) {
    runningPot += a.amount || 0;
    const rec = perPlayer[a.seat];
    if (!rec) continue;
    const nBoard = streetOrder[a.street] ?? 0;
    const visible = board.slice(0, nBoard);
    const ev = evaluateBest([...rec.hole.map(parseCardCode), ...visible], wildRanks);
    const strength = ev.category < 0 ? 0.35 : Math.min(1, 0.2 + ev.category / 9);

    // Heuristic EV-loss: aggressive with weak hand or folding strong hand loses EV.
    let evLoss = 0, quality = 0.75;
    if ((a.action === 'raise' || a.action === 'bet') && strength < 0.35) { evLoss = runningPot * 0.4; quality = 0.4; }
    else if (a.action === 'fold' && strength > 0.7) { evLoss = runningPot * 0.5; quality = 0.3; }
    else if (a.action === 'call' && strength < 0.25) { evLoss = (a.amount || 0) * 0.6; quality = 0.45; }
    else if ((a.action === 'raise' || a.action === 'bet') && strength > 0.6) quality = 0.9;
    else if (a.action === 'check' && strength > 0.8) { evLoss = runningPot * 0.2; quality = 0.6; }

    const delta = moveDeltaFromEvLoss(evLoss, runningPot, quality);
    rec.moves.push({
      street: a.street, action: a.action, amount: a.amount || 0,
      handLabel: ev.label, evLoss: Math.round(evLoss), quality: +quality.toFixed(2), delta,
    });
  }
  return perPlayer;
}

// Ask the LLM to judge (final deltas + reasoning) given the solver numbers.
async function llmJudge(history, analysis) {
  const solver = history.configSnapshot.confidence !== 'heuristic';
  const payload = Object.values(analysis).map((r) => ({
    seat: r.seat, name: r.name,
    moves: r.moves.map((m) => ({ street: m.street, action: m.action, handLabel: m.handLabel, evLoss: m.evLoss, solverDelta: m.delta, quality: m.quality })),
  }));
  const won = new Set((history.winners || []).map((w) => w.seat));

  const sys = `You are the JUDGE in a poker rating loop. A solver has already computed every EV magnitude and a per-move quality delta. You must NOT do arithmetic yourself. Read the solver numbers, weigh nuance (position, board texture, bet-sizing), and for EACH move set a final graded delta (keep it within ±2 of the solver's) and write ONE short sentence of reasoning. Also write one sentence summarizing the ending. Return STRICT JSON: {"moves":[{"seat","street","action","delta","reasoning"}],"ending":"..."}.`;
  const usr = `Board: ${history.board.join(' ')}. Winners seats: ${[...won].join(',') || 'n/a'} ${history.endedByFold ? '(by fold)' : '(at showdown)'}. Solver analysis:\n${JSON.stringify(payload)}`;

  const out = await azureChat([
    { role: 'system', content: sys },
    { role: 'user', content: usr },
  ], { temperature: 0.4, maxTokens: 900, json: true });

  if (!out) return null;
  try {
    const parsed = typeof out === 'string' ? JSON.parse(out) : out;
    if (parsed && Array.isArray(parsed.moves)) return parsed;
  } catch {}
  return null;
}

export async function gradeHand(history, room) {
  const analysis = solverAnalyze(history);
  const seats = Object.keys(analysis);
  if (!seats.length) return;

  const judged = await llmJudge(history, analysis).catch(() => null);
  const confidence = history.configSnapshot.confidence === 'heuristic' ? 'heuristic' : (judged ? 'solver' : 'heuristic');

  // Merge LLM final deltas + reasoning back onto solver moves.
  for (const r of Object.values(analysis)) {
    for (const m of r.moves) {
      const j = judged?.moves?.find((x) => x.seat === r.seat && x.street === m.street && x.action === m.action);
      m.finalDelta = j && typeof j.delta === 'number' ? Math.round(j.delta) : m.delta;
      m.reasoning = j?.reasoning || defaultReasoning(m);
    }
  }
  const ending = judged?.ending || (history.endedByFold ? 'Hand ended when everyone folded to the last player.' : 'Hand went to showdown; best five-card hand took the pot.');

  const winnerSeats = new Set((history.winners || []).map((w) => w.seat));

  for (const seat of seats) {
    const rec = analysis[seat];
    const player = history.players.find((p) => p.seat === +seat);
    if (!player || !player.userId || player.userId.startsWith('bot_')) continue;

    const moveSum = rec.moves.reduce((a, m) => a + m.finalDelta, 0);
    const won = winnerSeats.has(+seat);
    const earnedFactor = clamp(0.4 + rec.moves.reduce((a, m) => a + m.quality, 0) / Math.max(1, rec.moves.length) * 0.6, 0, 1);

    // Opponent strength weight: avg human opponent rating vs 1000.
    const opps = history.players.filter((p) => p.seat !== +seat && !p.folded);
    const opponentWeight = 1;
    const result = resultTerm(won, earnedFactor, opponentWeight);
    const handDelta = moveSum + result;
    const qualityScore = clamp(rec.moves.length ? rec.moves.reduce((a, m) => a + m.quality, 0) / rec.moves.length : 0.6, 0, 1);

    const rated = !!history.configSnapshot.rated;
    const format = history.configSnapshot.format || 'nlhe';

    updateUser(player.userId, (u) => {
      // Stats
      u.stats.handsPlayed += 1;
      if (won) u.stats.handsWon += 1;
      if (!history.endedByFold && !player.folded) u.stats.handsToShowdown += 1;
      if (rated) u.stats.ratedHands += 1; else u.stats.casualHands += 1;
      const oppHumans = opps.filter((p) => p.userId && !p.userId.startsWith('bot_')).length;
      if (oppHumans) u.stats.vsHumanHands += 1; else u.stats.vsBotHands += 1;
      const pot = (history.potBreakdown || []).reduce((a, p) => a + p.amount, 0);
      if (pot > u.stats.biggestPot) u.stats.biggestPot = pot;

      // XP always (rated + casual, PRD §8.2)
      const base = 40 + rec.moves.length * 6;
      const xp = xpForHand(base, qualityScore);
      u.xp += xp.amount;
      u.level = levelForXp(u.xp).level;
      u.xpEvents.unshift({ handId: history.handId, ...xp, source: 'hand', settledAt: Date.now() });
      u.xpEvents = u.xpEvents.slice(0, 60);

      // Rating only on rated tables (Glicko-2 per format, PRD §8.2, §8.5)
      const ratingEvent = {
        userId: player.userId, format, handId: history.handId,
        moveDeltas: rec.moves.map((m) => ({ street: m.street, action: m.action, evLoss: m.evLoss, delta: m.finalDelta, reasoning: m.reasoning })),
        resultTerm: result, earnedFactor: +earnedFactor.toFixed(2), opponentWeight,
        confidence, ending, handDelta,
        before: u.ratings[format]?.rating || 1000,
        after: u.ratings[format]?.rating || 1000,
        settledAt: Date.now(),
      };
      if (rated) {
        const score = handToGlickoScore(handDelta);
        const avgOppRating = 1000;
        const next = glickoUpdate(u.ratings[format], [{ rating: avgOppRating, rd: 120, score }]);
        ratingEvent.after = next.rating;
        u.ratings[format] = next;
      }
      u.ratingEvents.unshift(ratingEvent);
      u.ratingEvents = u.ratingEvents.slice(0, 60);

      // Store decision grades for the review/debrief surface.
      for (const m of rec.moves) {
        u.grades.unshift({
          handId: history.handId, seat: +seat, street: m.street, action: m.action,
          evLoss: m.evLoss, quality: m.quality, confidence,
          explanation: m.reasoning, delta: m.finalDelta, handLabel: m.handLabel,
        });
      }
      u.grades = u.grades.slice(0, 120);

      // Recompute rolling avg decision quality.
      const q = u.grades.slice(0, 40);
      u.stats.avgDecisionQuality = +(q.reduce((a, g) => a + g.quality, 0) / Math.max(1, q.length)).toFixed(3);
    });

    // Push the async settle to the player if connected.
    const conn = room.connections.get(player.userId);
    if (conn && conn.ws.readyState === 1) {
      const u = updateUser(player.userId, () => {});
      conn.ws.send(JSON.stringify({
        t: 'graded', handId: history.handId,
        xpSettled: u.xpEvents[0],
        ratingUpdated: u.ratingEvents[0],
        grades: rec.moves,
        ending,
      }));
    }
  }
}

function defaultReasoning(m) {
  if (m.finalDelta > 0) return `Solid ${m.action} with ${m.handLabel}; +EV given the info at the time.`;
  if (m.finalDelta < 0) return `${cap(m.action)} here spilled ~${m.evLoss} in EV — the line was too loose for the spot.`;
  return `${cap(m.action)} is a standard, roughly break-even play.`;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
