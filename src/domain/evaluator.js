// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — hand evaluator (PRD §3.3, §12 Appendix)
// Best 5-of-7, exact tie-breaking, optional wild ranks (Five of a Kind tops).
// Cards are { rank: 2..14, suit: 0..3 }. Returns a comparable score object.
// ═══════════════════════════════════════════════════════════════════════════

export const HAND_CATEGORIES = [
  'High Card', 'One Pair', 'Two Pair', 'Three of a Kind', 'Straight',
  'Flush', 'Full House', 'Four of a Kind', 'Straight Flush', 'Five of a Kind',
];

const RANK_STR = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export function rankLabel(r) { return RANK_STR[r] || String(r); }

const SUIT_CHARS = ['S', 'H', 'D', 'C'];
const SUIT_SYMBOLS = ['♠', '♥', '♦', '♣'];
export function cardCode(card) { return `card_${rankLabel(card.rank)}${SUIT_CHARS[card.suit]}`; }
export function cardLabel(card) { return `${rankLabel(card.rank)}${SUIT_SYMBOLS[card.suit]}`; }

/** Parse a Phaser-style "card_10H" / "card_AS" string into { rank, suit }. */
export function parseCardCode(code) {
  if (!code) return null;
  const body = code.replace('card_', '');
  const suitCh = body.slice(-1);
  const rankStr = body.slice(0, -1);
  const suit = SUIT_CHARS.indexOf(suitCh);
  let rank = parseInt(rankStr, 10);
  if (rankStr === 'J') rank = 11;
  else if (rankStr === 'Q') rank = 12;
  else if (rankStr === 'K') rank = 13;
  else if (rankStr === 'A') rank = 14;
  return { rank, suit };
}

function combos(arr, k) {
  const res = [];
  const n = arr.length;
  const idx = Array.from({ length: k }, (_, i) => i);
  if (k > n) return res;
  while (true) {
    res.push(idx.map((i) => arr[i]));
    let i = k - 1;
    while (i >= 0 && idx[i] === i + n - k) i--;
    if (i < 0) break;
    idx[i]++;
    for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
  }
  return res;
}

// Score of a concrete 5-card hand (no wilds). Returns [category, ...tiebreakers].
function score5(cards) {
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const suits = cards.map((c) => c.suit);
  const isFlush = suits.every((s) => s === suits[0]);

  // Straight (A-2-3-4-5 wheel handled)
  let uniq = [...new Set(ranks)].sort((a, b) => b - a);
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0];
    else if (uniq[0] === 14 && uniq[1] === 5 && uniq[4] === 2) straightHigh = 5; // wheel
  }

  const counts = {};
  ranks.forEach((r) => (counts[r] = (counts[r] || 0) + 1));
  const groups = Object.entries(counts)
    .map(([r, c]) => ({ rank: +r, count: c }))
    .sort((a, b) => b.count - a.count || b.rank - a.rank);
  const kickers = groups.map((g) => g.rank);

  if (isFlush && straightHigh) return [8, straightHigh];
  if (groups[0].count === 4) return [7, groups[0].rank, groups[1].rank];
  if (groups[0].count === 3 && groups[1] && groups[1].count === 2) return [6, groups[0].rank, groups[1].rank];
  if (isFlush) return [5, ...ranks];
  if (straightHigh) return [4, straightHigh];
  if (groups[0].count === 3) return [3, groups[0].rank, ...kickers.slice(1)];
  if (groups[0].count === 2 && groups[1] && groups[1].count === 2) return [2, groups[0].rank, groups[1].rank, kickers[2]];
  if (groups[0].count === 2) return [1, groups[0].rank, ...kickers.slice(1)];
  return [0, ...ranks];
}

function scoreGreater(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const av = a[i] || 0, bv = b[i] || 0;
    if (av !== bv) return av > bv;
  }
  return false;
}

// Enumerate concrete substitutions for wild cards, keep best score.
// Five of a Kind is category 9 (above straight flush) — synthesized here.
function bestWithWilds(cards, wildRanks) {
  const wilds = cards.filter((c) => wildRanks.includes(c.rank));
  const naturals = cards.filter((c) => !wildRanks.includes(c.rank));
  if (wilds.length === 0) return score5(cards);

  // Candidate ranks/suits to substitute into.
  const candidateRanks = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
  const suits = [0, 1, 2, 3];
  let best = null;

  const substitute = (i, chosen) => {
    if (i === wilds.length) {
      const hand = [...naturals, ...chosen];
      // Detect Five of a Kind (5 same rank) — only possible with wilds.
      const counts = {};
      hand.forEach((c) => (counts[c.rank] = (counts[c.rank] || 0) + 1));
      let s;
      if (Object.values(counts).some((c) => c === 5)) {
        const fiveRank = +Object.entries(counts).find(([, c]) => c === 5)[0];
        s = [9, fiveRank];
      } else {
        s = score5(hand);
      }
      if (!best || scoreGreater(s, best)) best = s;
      return;
    }
    for (const r of candidateRanks) {
      for (const su of suits) {
        chosen.push({ rank: r, suit: su });
        substitute(i + 1, chosen);
        chosen.pop();
      }
    }
  };
  substitute(0, []);
  return best;
}

/**
 * Evaluate the best 5-card hand from up to 7 cards.
 * @param {{rank,suit}[]} cards
 * @param {number[]} wildRanks e.g. [11] for jacks wild
 * @returns {{ category:number, label:string, score:number[], best:object[] }}
 */
export function evaluateBest(cards, wildRanks = []) {
  const valid = cards.filter(Boolean);
  if (valid.length < 5) {
    // Partial (e.g. hole cards only): rough category from what we have.
    return { category: -1, label: 'Incomplete', score: [-1], best: valid };
  }
  let best = null;
  for (const five of combos(valid, 5)) {
    const s = wildRanks.length ? bestWithWilds(five, wildRanks) : score5(five);
    if (!best || scoreGreater(s, best.score)) best = { score: s, cards: five };
  }
  return {
    category: best.score[0],
    label: HAND_CATEGORIES[best.score[0]],
    score: best.score,
    best: best.cards,
  };
}

/** Compare two evaluated results. >0 if A wins, <0 if B, 0 tie. */
export function compareEval(a, b, naturalBeatsWild = false) {
  if (scoreGreater(a.score, b.score)) return 1;
  if (scoreGreater(b.score, a.score)) return -1;
  if (naturalBeatsWild && a.usedWild !== b.usedWild) return a.usedWild ? -1 : 1;
  return 0;
}

/** Convenience: label the hand category from hole + board (string codes ok). */
export function quickLabel(holeCodes, boardCodes, wildRanks = []) {
  const cards = [...(holeCodes || []), ...(boardCodes || [])]
    .filter(Boolean)
    .map((c) => (typeof c === 'string' ? parseCardCode(c) : c));
  if (cards.length < 5) {
    // Hole-only heuristic label
    const ranks = cards.map((c) => c.rank);
    if (ranks.length === 2 && ranks[0] === ranks[1]) return 'Pocket Pair';
    return 'High Card';
  }
  return evaluateBest(cards, wildRanks).label;
}
