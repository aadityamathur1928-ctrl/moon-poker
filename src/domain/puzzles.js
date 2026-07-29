// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — drill/puzzle generator (PRD §4.10). Solver-generated decision
// spots: "AK on this board, action on you." Deterministic per seed so a puzzle
// id always regenerates the same spot; correctness moves Puzzle Rating.
// ═══════════════════════════════════════════════════════════════════════════

import { evaluateBest, parseCardCode, cardLabel } from './evaluator.js';

const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function seedNum(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function drawDeck(rand) {
  const deck = [];
  for (let s = 0; s < 4; s++) for (const r of RANKS) deck.push({ rank: r, suit: s });
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  return deck;
}

// Monte-Carlo equity vs one random opponent on a given board (small sample).
function estimateEquity(hole, board, rand, iters = 400) {
  const used = new Set([...hole, ...board].map((c) => `${c.rank}-${c.suit}`));
  const remainingFull = [];
  for (let s = 0; s < 4; s++) for (const r of RANKS) { const k = `${r}-${s}`; if (!used.has(k)) remainingFull.push({ rank: r, suit: s }); }
  let win = 0, tie = 0;
  for (let it = 0; it < iters; it++) {
    const pool = remainingFull.slice();
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    let pi = 0;
    const villain = [pool[pi++], pool[pi++]];
    const need = 5 - board.length;
    const runout = [];
    for (let k = 0; k < need; k++) runout.push(pool[pi++]);
    const full = [...board, ...runout];
    const me = evaluateBest([...hole, ...full], []);
    const them = evaluateBest([...villain, ...full], []);
    const cmp = compareScore(me.score, them.score);
    if (cmp > 0) win++; else if (cmp === 0) tie++;
  }
  return (win + tie / 2) / iters;
}
function compareScore(a, b) { const n = Math.max(a.length, b.length); for (let i = 0; i < n; i++) { const av = a[i] || 0, bv = b[i] || 0; if (av !== bv) return av > bv ? 1 : -1; } return 0; }

const STREET_BY_BOARD = { 0: 'preflop', 3: 'flop', 4: 'turn', 5: 'river' };
const POSITIONS = ['UTG', 'MP', 'CO', 'BTN', 'SB', 'BB'];

/**
 * Generate a deterministic puzzle for a given id/seed.
 * @returns {{ id, format, hole, board, street, position, pot, toCall, equity, potOdds, solverBest, options, difficulty, prompt }}
 */
export function generatePuzzle(seed) {
  const rand = mulberry32(seedNum(String(seed)));
  const deck = drawDeck(rand);
  let di = 0;
  const hole = [deck[di++], deck[di++]];

  // Pick a street: weight toward flop/turn (most instructive).
  const roll = rand();
  const boardLen = roll < 0.18 ? 0 : roll < 0.55 ? 3 : roll < 0.82 ? 4 : 5;
  const board = [];
  for (let i = 0; i < boardLen; i++) board.push(deck[di++]);

  const equity = estimateEquity(hole, board, rand);
  const pot = Math.round((60 + rand() * 340) / 10) * 10;
  const betFrac = 0.4 + rand() * 0.7;
  const toCall = Math.round((pot * betFrac) / 10) * 10;
  const potOdds = toCall / (pot + toCall);
  const position = POSITIONS[Math.floor(rand() * POSITIONS.length)];

  // Solver best: compare equity to pot odds with a value/aggression band.
  let solverBest;
  if (boardLen === 0) {
    solverBest = equity > 0.58 ? 'raise' : equity > 0.42 ? 'call' : 'fold';
  } else {
    const edge = equity - potOdds;
    if (equity > 0.72) solverBest = 'raise';
    else if (edge > 0.06) solverBest = 'call';
    else if (edge > -0.04) solverBest = rand() > 0.5 ? 'call' : 'check';
    else solverBest = 'fold';
  }
  const options = toCall > 0 ? ['fold', 'call', 'raise'] : ['check', 'bet', 'fold'];
  if (!options.includes(solverBest)) solverBest = options.includes('call') ? 'call' : 'check';

  const difficulty = Math.round(clamp(1 + Math.abs(equity - potOdds) < 0.08 ? 4 : Math.abs(equity - 0.5) < 0.12 ? 3 : 2, 1, 5));

  const street = STREET_BY_BOARD[boardLen];
  const prompt = boardLen === 0
    ? `You’re in ${position} with ${hole.map(cardLabel).join(' ')}. Action folds to you. What’s the play?`
    : `You hold ${hole.map(cardLabel).join(' ')} on ${board.map(cardLabel).join(' ')} (${street}). Pot is ${pot}, villain bets ${toCall}. Action on you.`;

  return {
    id: String(seed),
    format: 'nlhe',
    hole: hole.map(cardLabel),
    holeCodes: hole,
    board: board.map(cardLabel),
    boardCodes: board,
    street, position, pot, toCall,
    equity: +equity.toFixed(3),
    potOdds: +potOdds.toFixed(3),
    solverBest,
    options,
    difficulty,
    prompt,
  };
}

export function gradePuzzle(puzzle, chosen) {
  const correct = chosen === puzzle.solverBest;
  // Partial credit: call vs check/bet near-ties count as close.
  const close = !correct && (
    (puzzle.solverBest === 'call' && (chosen === 'check' || chosen === 'raise')) ||
    (puzzle.solverBest === 'check' && chosen === 'call')
  );
  return { correct, close };
}

function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
