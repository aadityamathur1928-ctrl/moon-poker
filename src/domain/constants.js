// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — shared domain constants (PRD §3, §4, §6, §8)
// Plain JS so both the browser bundle and the Node game server can import it.
// ═══════════════════════════════════════════════════════════════════════════

/** Rating pools / formats (PRD §6.1 `type Format`, §8.5). Extensible. */
export const FORMATS = ['nlhe', 'wild', 'tournament'];

export const FORMAT_LABELS = {
  nlhe: 'No-Limit Hold’em',
  wild: 'Wild Cards',
  tournament: 'Tournament',
};

/** Powers (PRD §4.5). Two integrity classes: info-powers + blind swap. */
export const POWER_TYPES = ['godHand', 'blindSwap', 'peek', 'forceShow', 'timeSteal'];

export const POWER_META = {
  godHand:   { label: 'God Hand',   icon: '🖐️', vision: true,  desc: 'Reveal cards at hand end (contested showdowns only, capped).' },
  peek:      { label: 'Peek',       icon: '👁️', vision: true,  desc: 'Peek at one community card before it turns.' },
  forceShow: { label: 'Force Show', icon: '🔦', vision: true,  desc: 'Force an opponent to reveal one hole card at showdown.' },
  timeSteal: { label: 'Time Steal', icon: '⏱️', vision: false, desc: 'Steal 15s from an opponent’s clock.' },
  blindSwap: { label: 'Blind Swap', icon: '🔄', vision: false, desc: 'Swap a hole card before either player has seen it (fully blind).' },
};

/** Card-vision powers break Blind-Swap blindness (PRD §9). */
export const VISION_POWERS = POWER_TYPES.filter((p) => POWER_META[p].vision);

/**
 * Curated named rulesets — each is its own rated Glicko pool (PRD §8.4).
 * Rated tables MUST pick from this menu; arbitrary combos stay Casual.
 */
export const RULESETS = [
  {
    id: 'nlhe-standard',
    name: 'No-Limit Hold’em',
    format: 'nlhe',
    blurb: 'The standard game. Solver-graded, cleanest skill signal.',
    variant: { name: 'Standard', wildRanks: [], naturalBeatsWild: true, bettingStructure: 'no-limit', smallBlind: 10, bigBlind: 20, ante: 0, startingStack: 1500 },
    powers: [],
    confidence: 'solver',
  },
  {
    id: 'wild-jacks',
    name: 'Wild Jacks',
    format: 'wild',
    blurb: 'Jacks are wild — Five of a Kind is live. Heuristic-graded, lighter impact.',
    variant: { name: 'Wild Jacks', wildRanks: [11], naturalBeatsWild: true, bettingStructure: 'no-limit', smallBlind: 10, bigBlind: 20, ante: 0, startingStack: 1500 },
    powers: [],
    confidence: 'heuristic',
  },
  {
    id: 'godhand-holdem',
    name: 'God-Hand Hold’em',
    format: 'nlhe',
    blurb: 'Everyone wields info-powers. Symmetric, so it’s ratable in its own pool.',
    variant: { name: 'Standard', wildRanks: [], naturalBeatsWild: true, bettingStructure: 'no-limit', smallBlind: 10, bigBlind: 20, ante: 0, startingStack: 1500 },
    powers: ['godHand', 'peek', 'forceShow', 'timeSteal'],
    confidence: 'heuristic',
  },
  {
    id: 'blindswap-nlhe',
    name: 'Blind-Swap Hold’em',
    format: 'nlhe',
    blurb: 'Pre-peek blind swaps only. Vision powers are excluded to preserve blindness.',
    variant: { name: 'Standard', wildRanks: [], naturalBeatsWild: true, bettingStructure: 'no-limit', smallBlind: 10, bigBlind: 20, ante: 0, startingStack: 1500 },
    powers: ['blindSwap', 'timeSteal'],
    blindSwap: { preLookOnly: true, blockVisionPowers: true },
    confidence: 'heuristic',
  },
];

export const RULESET_BY_ID = Object.fromEntries(RULESETS.map((r) => [r.id, r]));

/** Rank tiers (chess.com-style classes) → tier/title from rating (PRD §8.6). */
export const RANK_TIERS = [
  { name: 'Wood',      minRating: 0,    icon: '🪵' },
  { name: 'Bronze',    minRating: 900,  icon: '🥉' },
  { name: 'Silver',    minRating: 1100, icon: '🥈' },
  { name: 'Gold',      minRating: 1300, icon: '🥇' },
  { name: 'Platinum',  minRating: 1500, icon: '💠' },
  { name: 'Diamond',   minRating: 1700, icon: '💎' },
  { name: 'Master',    minRating: 1900, icon: '♟️' },
  { name: 'Grandmaster', minRating: 2100, icon: '👑' },
];

export function tierForRating(rating) {
  let tier = RANK_TIERS[0];
  for (const t of RANK_TIERS) if (rating >= t.minRating) tier = t;
  return tier;
}

/** Turn timing (PRD §3.4). */
export const DEFAULT_TURN_SECONDS = 30;
export const DEFAULT_TIME_BANK_SECONDS = 30;

/** XP formula (PRD §8.1): floor 22% + quality 78%. */
export const XP_FLOOR_WEIGHT = 0.22;
export const XP_QUALITY_WEIGHT = 0.78;

/** A default RoomConfig (PRD §6.2). Casual, standard. */
export function defaultRoomConfig(overrides = {}) {
  return {
    rated: false,
    rulesetId: undefined,
    format: 'nlhe',
    variant: { name: 'Standard', wildRanks: [], naturalBeatsWild: true, bettingStructure: 'no-limit', smallBlind: 10, bigBlind: 20, ante: 0, startingStack: 1500 },
    maxSeats: 6,
    buyIn: { min: 500, max: 10000, startingStack: 1500 },
    // `amount` is the fresh stack granted on a re-buy after busting. Bots and
    // humans both use it, so nobody exceeds buyIn.max inconsistently.
    rebuy: { allowed: true, amount: 10000, maxTopUp: 10000 },
    turnSeconds: DEFAULT_TURN_SECONDS,
    timeBankSeconds: DEFAULT_TIME_BANK_SECONDS,
    powers: { enabled: false, allowed: [] },
    blindSwap: undefined,
    av: { video: true, audio: true, chat: true },
    buddy: { enabled: true, mode: 'normal', historyDepth: 20 },
    spectators: { allowed: true, holeCards: 'showdown', chatWithPlayers: false },
    winningsVisibility: 'everyone',
    botFill: { enabled: true, count: 2, difficulty: 'medium' },
    matchPrefs: undefined,
    ...overrides,
  };
}

/**
 * Build a rated RoomConfig from a named ruleset (PRD §8.4 — rated pools use the
 * curated menu). Applies the Blind-Swap blindness invariant (PRD §9).
 */
export function ratedConfigFromRuleset(rulesetId, overrides = {}) {
  const rs = RULESET_BY_ID[rulesetId];
  if (!rs) throw new Error(`Unknown ruleset ${rulesetId}`);
  const cfg = defaultRoomConfig({
    rated: true,
    rulesetId,
    format: rs.format,
    variant: { ...rs.variant },
    powers: { enabled: rs.powers.length > 0, allowed: [...rs.powers] },
    // Rated standardization (PRD §2, §8.2): spectator cards hidden till showdown, buddy rules-only.
    spectators: { allowed: true, holeCards: 'showdown', chatWithPlayers: false },
    buddy: { enabled: true, mode: 'normal', historyDepth: 20, ratedRulesOnly: true },
    ...overrides,
  });
  if (rs.blindSwap) cfg.blindSwap = { ...rs.blindSwap };
  return cfg;
}

/** Validate the Blind-Swap invariant (PRD §9): no vision powers in a swap pool. */
export function violatesBlindnessInvariant(config) {
  const allowed = config?.powers?.allowed || [];
  if (!allowed.includes('blindSwap')) return false;
  return allowed.some((p) => VISION_POWERS.includes(p));
}
