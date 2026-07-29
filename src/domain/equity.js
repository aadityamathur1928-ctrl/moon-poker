// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — hero hand equity (win probability) via Monte-Carlo.
// Given the hero's two hole cards, the current board, and how many opponents
// are still live, estimate P(hero wins the pot) by sampling random opponent
// holes + random board completions from the unseen deck and evaluating showdowns
// with the same evaluator the engine uses. Ties split credit (1/nWinners).
//
// Deterministic-friendly: accepts an optional RNG so tests/replays are stable.
// Cheap by design (bounded trials) — this runs server-side per redacted snapshot
// only for the viewing player, so it never leaks opponent info.
// ═══════════════════════════════════════════════════════════════════════════

import { evaluateBest, compareEval, parseCardCode } from './evaluator.js';

function fullDeck() {
  const deck = [];
  for (let rank = 2; rank <= 14; rank++) {
    for (let suit = 0; suit < 4; suit++) deck.push({ rank, suit });
  }
  return deck;
}

function key(c) { return c.rank * 4 + c.suit; }

/**
 * @param {Array<{rank,suit}|string>} holeIn   hero's 2 hole cards
 * @param {Array<{rank,suit}|string>} boardIn  0..5 community cards
 * @param {number} opponents                   live opponents (>=1)
 * @param {object} [opts] { trials=800, wildRanks=[], rng=Math.random }
 * @returns {number|null} win equity in [0,1], or null if not computable
 */
export function heroEquity(holeIn, boardIn, opponents, opts = {}) {
  const trials = opts.trials || 800;
  const wildRanks = opts.wildRanks || [];
  const rng = opts.rng || Math.random;

  const toCard = (c) => (typeof c === 'string' ? parseCardCode(c) : c);
  const hole = (holeIn || []).map(toCard).filter(Boolean);
  const board = (boardIn || []).map(toCard).filter(Boolean);

  // Need both hole cards to say anything meaningful; opponents must be >=1.
  if (hole.length < 2 || opponents < 1) return null;

  // Remaining deck = full 52 minus everything already visible to the hero.
  const seen = new Set([...hole, ...board].map(key));
  const deckBase = fullDeck().filter((c) => !seen.has(key(c)));

  const boardNeed = 5 - board.length;
  const draw = opponents * 2 + boardNeed;
  if (draw > deckBase.length) return null; // not enough cards (shouldn't happen)

  const heroCards7 = [...hole, ...board];
  let winPoints = 0;

  for (let t = 0; t < trials; t++) {
    // Partial Fisher–Yates: shuffle just the first `draw` slots of a copy.
    const deck = deckBase.slice();
    for (let i = 0; i < draw; i++) {
      const j = i + Math.floor(rng() * (deck.length - i));
      const tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
    }
    let idx = 0;
    // Complete the board.
    const fullBoard = board.slice();
    for (let b = 0; b < boardNeed; b++) fullBoard.push(deck[idx++]);

    // Hero's final 7-card hand.
    const heroEval = evaluateBest([...heroCards7.slice(0, hole.length), ...fullBoard], wildRanks);

    // Each opponent gets 2 random holes; find the best opponent hand.
    let heroBeatsAll = true;
    let tiedWith = 0;
    for (let o = 0; o < opponents; o++) {
      const oppHole = [deck[idx++], deck[idx++]];
      const oppEval = evaluateBest([...oppHole, ...fullBoard], wildRanks);
      const cmp = compareEval(heroEval, oppEval);
      if (cmp < 0) { heroBeatsAll = false; break; }
      if (cmp === 0) tiedWith++;
    }
    if (heroBeatsAll) winPoints += 1 / (1 + tiedWith); // split ties
  }

  return winPoints / trials;
}
