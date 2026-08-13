// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — authoritative rules engine (PRD §3, §6.3, §9)
// Server-authoritative GameState machine: dealing, betting, side pots,
// wild-card evaluation, powers, auditable RNG (seed+hash), per-user redaction.
//
// Pure & headless: no I/O, no timers. The server drives it and broadcasts
// redacted snapshots. Same module can run in-browser for solo/preview.
// ═══════════════════════════════════════════════════════════════════════════

import { evaluateBest, compareEval, cardCode } from './evaluator.js';
import { heroEquity } from './equity.js';

const SUITS = 4;
const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
export const STREETS = ['preflop', 'flop', 'turn', 'river', 'showdown'];

// ── Auditable RNG (PRD §9): seed + hash, deterministic shuffle ──────────────
function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashSeed(seed) {
  // Cheap non-crypto hash for the audit proof (seed committed before deal).
  let h = 5381;
  for (let i = 0; i < seed.length; i++) h = (h * 33) ^ seed.charCodeAt(i);
  return (h >>> 0).toString(16).padStart(8, '0');
}

function freshDeck() {
  const d = [];
  for (let s = 0; s < SUITS; s++) for (const r of RANKS) d.push({ rank: r, suit: s });
  return d;
}
function shuffleWithSeed(deck, seed) {
  const rand = mulberry32(xmur3(seed)());
  const d = [...deck];
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

export class PokerEngine {
  /**
   * @param {object} config RoomConfig (PRD §6.2)
   */
  constructor(config) {
    this.config = config;
    this.handNo = 0;
    this.button = 0;
    this.state = null; // current GameState
    this.log = [];     // ActionRecord[] for the current hand
    this.onEvent = () => {};
  }

  get wildRanks() { return this.config.variant?.wildRanks || []; }
  get naturalBeatsWild() { return this.config.variant?.naturalBeatsWild !== false; }

  /**
   * Start a new hand. `seats` = array of { seat, userId, name, isBot, difficulty, stack }.
   * Only seats with stack > 0 are dealt in.
   */
  startHand(seats, seedInput) {
    this.handNo += 1;
    const live = seats.filter((s) => s.stack > 0);
    if (live.length < 2) return null;

    // Advance button to next live seat.
    const order = seats.map((s) => s.seat);
    this.button = this._nextOccupied(this.button, seats);

    const seed = seedInput || `${Date.now()}-${this.handNo}-${Math.random()}`;
    const deck = shuffleWithSeed(freshDeck(), seed);
    let di = 0;

    const players = live.map((s) => ({
      seat: s.seat,
      userId: s.userId,
      botId: s.isBot ? s.userId : undefined,
      name: s.name,
      isBot: !!s.isBot,
      difficulty: s.difficulty || 'medium',
      hole: [deck[di++], deck[di++]],
      startStack: s.stack,
      stack: s.stack,
      bet: 0,          // amount in front this street
      committed: 0,    // total across the hand (for side pots)
      folded: false,
      allIn: false,
      hasActed: false,
      lastAction: null,
      revealed: false, // for God Hand / showdown
      swapUsed: false,
      peekedCard: null,
    }));

    // Blinds (heads-up: button posts SB). PRD §3.1 standard action order.
    const n = players.length;
    const btnPos = players.findIndex((p) => p.seat === this.button);
    const sbPos = n === 2 ? btnPos : (btnPos + 1) % n;
    const bbPos = n === 2 ? (btnPos + 1) % n : (btnPos + 2) % n;
    const sb = this.config.variant.smallBlind;
    const bb = this.config.variant.bigBlind;
    const ante = this.config.variant.ante || 0;

    if (ante) players.forEach((p) => this._commit(p, Math.min(ante, p.stack)));
    this._commit(players[sbPos], Math.min(sb, players[sbPos].stack), 'SB');
    this._commit(players[bbPos], Math.min(bb, players[bbPos].stack), 'BB');

    const firstToAct = n === 2 ? sbPos : (bbPos + 1) % n;

    this.state = {
      handId: `${this.handNo}-${seed.slice(-6)}`,
      roomId: this.config.roomId,
      handNo: this.handNo,
      button: this.button,
      street: 'preflop',
      deck: deck.slice(di),
      board: [],
      players,
      currentBet: bb,
      lastRaiseSize: bb,
      minRaise: bb,
      toActPos: firstToAct,
      pots: [],
      powersUsed: [],
      rng: { seed, hash: hashSeed(seed) },
      swapWindow: this._blindSwapEnabled(),   // pre-peek swap window open?
      config: this.config,
      winners: null,
      endedByFold: false,
    };
    this.log = [];
    this._labelHands(); // preflop labels (pocket pair / high card)
    return this.state;
  }

  _blindSwapEnabled() {
    const allowed = this.config.powers?.allowed || [];
    return this.config.powers?.enabled && allowed.includes('blindSwap');
  }

  _commit(player, amount, tag) {
    const amt = Math.min(amount, player.stack);
    player.stack -= amt;
    player.bet += amt;
    player.committed += amt;
    if (player.stack === 0) player.allIn = true;
    if (tag) player.lastAction = tag;
    return amt;
  }

  _nextOccupied(fromSeat, seats) {
    const seatNums = seats.map((s) => s.seat).sort((a, b) => a - b);
    if (!seatNums.length) return fromSeat;
    // Find the next present seat strictly greater than fromSeat (wrapping around).
    // This works even when `fromSeat` (last hand's button) is NO LONGER seated —
    // we advance from its numeric position rather than jumping to seat 0.
    const withStack = (cand) => { const s = seats.find((x) => x.seat === cand); return s && s.stack > 0; };
    // Candidates greater than fromSeat, then those wrapping from the start.
    const ordered = [...seatNums.filter((n) => n > fromSeat), ...seatNums.filter((n) => n <= fromSeat)];
    for (const cand of ordered) if (withStack(cand)) return cand;
    return fromSeat;
  }

  activePlayers() { return this.state.players.filter((p) => !p.folded); }
  playerAt(pos) { return this.state.players[pos]; }
  playerBySeat(seat) { return this.state.players.find((p) => p.seat === seat); }

  /**
   * Apply an action from the player whose turn it is.
   * action ∈ 'fold'|'check'|'call'|'bet'|'raise'|'allin'
   * amount = the TOTAL bet the player wants in front (for bet/raise).
   */
  applyAction(seat, action, amount = 0) {
    const s = this.state;
    if (!s || s.street === 'showdown') return { ok: false, error: 'hand over' };
    const player = s.players[s.toActPos];
    if (!player || player.seat !== seat) return { ok: false, error: 'not your turn' };
    if (player.folded || player.allIn) return { ok: false, error: 'cannot act' };

    // Once a player acts, the pre-peek blind-swap window closes for them.
    s.swapWindow = false;

    const toCall = s.currentBet - player.bet;
    let record = { seat, street: s.street, action, amount: 0 };

    if (action === 'fold') {
      player.folded = true;
      player.lastAction = 'Fold';
    } else if (action === 'check') {
      if (toCall > 0) return { ok: false, error: 'cannot check facing a bet' };
      player.lastAction = 'Check';
    } else if (action === 'call') {
      const paid = this._commit(player, toCall);
      player.lastAction = paid < toCall ? 'All-In Call' : `Call`;
      record.amount = paid;
    } else if (action === 'bet' || action === 'raise') {
      const target = Math.max(amount, s.currentBet + s.minRaise);
      const cappedTarget = Math.min(target, player.bet + player.stack);
      const delta = cappedTarget - player.bet;
      const raiseIncrement = cappedTarget - s.currentBet;
      this._commit(player, delta);
      // Short all-in that doesn't reach a full raise does NOT reopen action (PRD §3.2).
      const fullRaise = raiseIncrement >= s.minRaise;
      if (fullRaise) {
        s.minRaise = raiseIncrement;
        s.lastRaiseSize = raiseIncrement;
      }
      s.currentBet = Math.max(s.currentBet, cappedTarget);
      player.lastAction = player.allIn ? 'All-In' : (action === 'bet' ? `Bet ${cappedTarget}` : `Raise ${cappedTarget}`);
      record.amount = cappedTarget;
      // Reopen action for others only on a full raise.
      if (fullRaise) s.players.forEach((p) => { if (p !== player && !p.folded && !p.allIn) p.hasActed = false; });
    } else if (action === 'allin') {
      const delta = player.stack;
      const target = player.bet + delta;
      const raiseIncrement = target - s.currentBet;
      this._commit(player, delta);
      if (target > s.currentBet) {
        const fullRaise = raiseIncrement >= s.minRaise;
        if (fullRaise) { s.minRaise = raiseIncrement; s.players.forEach((p) => { if (p !== player && !p.folded && !p.allIn) p.hasActed = false; }); }
        s.currentBet = target;
      }
      player.lastAction = 'All-In';
      record.amount = target;
    } else {
      return { ok: false, error: 'unknown action' };
    }

    player.hasActed = true;
    this.log.push(record);
    this._afterAction();
    return { ok: true, state: this.state };
  }

  _afterAction() {
    const s = this.state;
    const live = this.activePlayers();

    // Everyone folded but one → award pot, hand ends.
    if (live.length === 1) { this._settle(true); return; }

    const canAct = live.filter((p) => !p.allIn);
    const roundClosed = canAct.every((p) => p.hasActed && p.bet === s.currentBet);

    if (roundClosed) {
      // If ≤1 player can still act, run out remaining streets to showdown.
      this._advanceStreet();
    } else {
      s.toActPos = this._nextToAct(s.toActPos);
    }
  }

  _nextToAct(fromPos) {
    const n = this.state.players.length;
    for (let k = 1; k <= n; k++) {
      const pos = (fromPos + k) % n;
      const p = this.state.players[pos];
      if (!p.folded && !p.allIn) return pos;
    }
    return fromPos;
  }

  // Label each still-live player's current best hand vs the board. The redaction
  // layer decides who may actually SEE each label (self / showdown / revealed),
  // so computing them here never leaks hidden info (PRD §6.3, §9).
  _labelHands() {
    const s = this.state;
    for (const p of s.players) {
      if (p.folded) continue;
      const cards = [...p.hole, ...s.board];
      if (cards.length >= 5) {
        const ev = evaluateBest(cards, this.wildRanks);
        p.handEval = ev;
        p.handLabel = ev.label;
      } else {
        // Preflop: only two hole cards — a light, honest label.
        p.handLabel = p.hole[0].rank === p.hole[1].rank ? 'Pocket Pair' : 'High Card';
      }
    }
  }

  _advanceStreet() {
    const s = this.state;
    s.players.forEach((p) => { p.bet = 0; p.hasActed = false; });
    s.currentBet = 0;
    s.minRaise = this.config.variant.bigBlind;

    const canAct = this.activePlayers().filter((p) => !p.allIn);

    const deal = (n) => { for (let i = 0; i < n; i++) s.board.push(s.deck.shift()); };
    if (s.street === 'preflop') { deal(3); s.street = 'flop'; }
    else if (s.street === 'flop') { deal(1); s.street = 'turn'; }
    else if (s.street === 'turn') { deal(1); s.street = 'river'; }
    else if (s.street === 'river') { this._settle(false); return; }

    // Re-evaluate every live player's made hand against the new board.
    this._labelHands();

    // If nobody can act (all-in), we're "running it out": remaining streets must
    // still be dealt, but ONE AT A TIME with a pause between them (driven by the
    // Room) so the board animates and the winner isn't revealed before the cards
    // land. We deal just this street and flag that a run-out is in progress; the
    // Room calls runoutStep() to deal each subsequent street, then settle.
    if (canAct.length <= 1) {
      s.runningOut = true;                 // more cards will arrive on a timer
      s.toActPos = -1;                     // nobody to act during a run-out
      return;
    }
    s.runningOut = false;
    s.toActPos = this._firstToActPostflop();
  }

  // Deal the next street of an all-in run-out, or settle once the river is out.
  // Returns { done } — done:true means the hand has been settled (showdown).
  runoutStep() {
    const s = this.state;
    if (!s || s.street === 'showdown') return { done: true };
    if (s.street === 'river') { this._settle(false); return { done: true }; }
    // Advance one more street (deal flop/turn/river). _advanceStreet re-sets
    // runningOut=true when still all-in, so we can keep stepping.
    this._advanceStreet();
    return { done: this.state.street === 'showdown' };
  }

  // Watchdog escape hatch: deal out any remaining community cards immediately and
  // settle. Called by the Room only if a paced run-out ever stalls, so a hand can
  // never hang with chips committed and no winner. Idempotent once at showdown.
  forceSettle() {
    const s = this.state;
    if (!s || s.street === 'showdown') return;
    const deal = (n) => { for (let i = 0; i < n && s.deck.length; i++) s.board.push(s.deck.shift()); };
    // Fill the board up to 5 community cards, then settle.
    deal(Math.max(0, 5 - s.board.length));
    s.runningOut = false;
    this._settle(false);
  }

  _firstToActPostflop() {
    const s = this.state;
    const btnPos = s.players.findIndex((p) => p.seat === s.button);
    for (let k = 1; k <= s.players.length; k++) {
      const pos = (btnPos + k) % s.players.length;
      const p = s.players[pos];
      if (!p.folded && !p.allIn) return pos;
    }
    return btnPos;
  }

  // ── Side-pot construction + showdown (PRD §3.2 chip conservation) ──────────
  _buildPots() {
    const s = this.state;
    const contribs = s.players.map((p) => ({ seat: p.seat, folded: p.folded, amt: p.committed }));
    const pots = [];
    let remaining = contribs.filter((c) => c.amt > 0);
    while (remaining.length) {
      const min = Math.min(...remaining.map((c) => c.amt));
      const layer = min * remaining.length;
      const eligible = remaining.filter((c) => !c.folded).map((c) => c.seat);
      pots.push({ amount: layer, eligible });
      remaining = remaining.map((c) => ({ ...c, amt: c.amt - min })).filter((c) => c.amt > 0);
    }
    // Merge adjacent pots with identical eligibility.
    const merged = [];
    for (const pot of pots) {
      const last = merged[merged.length - 1];
      if (last && last.eligible.join(',') === pot.eligible.join(',')) last.amount += pot.amount;
      else merged.push(pot);
    }
    return merged;
  }

  _settle(byFold) {
    const s = this.state;
    s.street = 'showdown';
    s.endedByFold = byFold;
    s.pots = this._buildPots();

    // Evaluate everyone still in.
    const results = {};
    for (const p of s.players) {
      if (p.folded) continue;
      const ev = evaluateBest([...p.hole, ...s.board], this.wildRanks);
      results[p.seat] = ev;
      p.handEval = ev;
      p.handLabel = ev.label;
    }

    const winners = [];
    for (const pot of s.pots) {
      const contenders = pot.eligible.filter((seat) => results[seat]);
      if (!contenders.length) continue;
      // Find best among contenders.
      let best = [];
      for (const seat of contenders) {
        if (!best.length) { best = [seat]; continue; }
        const cmp = compareEval(results[seat], results[best[0]], this.naturalBeatsWild);
        if (cmp > 0) best = [seat];
        else if (cmp === 0) best.push(seat);
      }
      const share = Math.floor(pot.amount / best.length);
      let rem = pot.amount - share * best.length;
      best.forEach((seat, i) => {
        const p = this.playerBySeat(seat);
        const amt = share + (i < rem ? 1 : 0); // odd chip to first
        p.stack += amt;
        winners.push({ seat, amount: amt, hand: results[seat]?.label, potIndex: s.pots.indexOf(pot) });
      });
    }
    // Reveal non-folded hands at showdown (unless everyone folded to one).
    if (!byFold) s.players.forEach((p) => { if (!p.folded) p.revealed = true; });
    s.winners = winners;
    this.state = s;
  }

  // ── Powers (PRD §4.5) ──────────────────────────────────────────────────────
  usePower(seat, type, targets = []) {
    const s = this.state;
    const allowed = this.config.powers?.allowed || [];
    if (!this.config.powers?.enabled || !allowed.includes(type)) return { ok: false, error: 'power not enabled' };
    const player = this.playerBySeat(seat);
    if (!player) return { ok: false, error: 'no seat' };

    // Each power returns `info` — a small payload the server relays back to the
    // acting player so the UI can show clear feedback (peeked card, a toast, etc).
    let info = { power: type };
    if (type === 'blindSwap') {
      // PRD §9: must resolve pre-peek. Window closes once the player acts.
      if (!s.swapWindow || player.swapUsed) return { ok: false, error: 'Blind-swap window is closed (only before you act).' };
      const idx = targets[0] === 1 ? 1 : 0;
      if (!s.deck.length) return { ok: false, error: 'No cards left to swap.' };
      player.hole[idx] = s.deck.shift();
      player.swapUsed = true;
      info.message = 'Blind-swapped a hole card (sight unseen).';
      info.newHole = player.hole.map(cardCode); // so the UI refreshes your hand
    } else if (type === 'peek') {
      if (!s.deck.length) return { ok: false, error: 'No card to peek at.' };
      player.peekedCard = s.deck[0]; // next community card
      info.peekedCard = cardCode(player.peekedCard);
      info.message = 'Peeked at the next community card.';
    } else if (type === 'forceShow') {
      const target = this.playerBySeat(targets[0]);
      if (!target) return { ok: false, error: 'Pick a valid opponent to force-show.' };
      target.forceShown = true;
      info.message = `Forcing that opponent to reveal a card at showdown.`;
      info.targetSeat = targets[0];
    } else if (type === 'godHand') {
      // Contested-showdown only: reveal at hand end.
      player.godHandRequested = true;
      info.message = 'God Hand armed — cards reveal at showdown.';
    } else if (type === 'timeSteal') {
      // Realtime concern; the server shaves the current actor's clock and confirms.
      info.message = 'Time Steal — 15s shaved from the clock.';
    }
    s.powersUsed.push({ type, bySeat: seat, targets, hand: s.handId, street: s.street });
    return { ok: true, state: this.state, info };
  }

  // ── Voluntary show: a player elects to reveal their own hole cards. Allowed at
  //    showdown, or after everyone else folded to them (a "show the bluff" flex).
  //    Sets `revealed`, which the redaction layer then exposes to all viewers. ──
  showCards(seat) {
    const s = this.state;
    if (!s) return { ok: false, error: 'no hand' };
    const player = this.playerBySeat(seat);
    if (!player) return { ok: false, error: 'no seat' };
    const contested = s.players.filter((p) => !p.folded).length > 1;
    const isShowdown = s.street === 'showdown';
    // A FOLDED player may always flash their cards (show a bluff) — the pot is no
    // longer theirs, so there's nothing to protect. A still-live player may reveal
    // at showdown or once they're the last one standing, but NOT while the pot is
    // still contested (that would leak live info).
    if (!player.folded && contested && !isShowdown) {
      return { ok: false, error: 'can only show at showdown or after winning' };
    }
    player.revealed = true;
    return { ok: true, state: this.state };
  }

  // ── Redaction (PRD §6.3, §9): what a given viewer may see ───────────────────
  redactFor(viewerUserId, opts = {}) {
    const s = this.state;
    if (!s) return null;
    const isShowdown = s.street === 'showdown';
    const spectatorMode = opts.spectator; // 'showdown' | 'delayed' | 'live'

    // Live opponents still contesting the pot (not folded, not the viewer).
    const liveOpponents = s.players.filter(
      (p) => !p.folded && p.userId && p.userId !== viewerUserId
    ).length;

    const players = s.players.map((p) => {
      const isSelf = p.userId && p.userId === viewerUserId;
      let showHole = false;
      if (isSelf) showHole = true;
      // A player who explicitly chose to reveal (Show Cards) is visible to
      // everyone — at showdown OR after folding to flash a bluff mid-hand.
      else if (p.revealed) showHole = true;
      else if (p.forceShown && isShowdown) showHole = true;
      else if (spectatorMode === 'live') showHole = true;
      else if (opts.godHandViewer && p.godHandRequested && isShowdown) showHole = true;

      // Hero win-equity: only for the viewing player, pre-showdown, while still
      // in the hand and facing opponents. Computed from cards the viewer already
      // sees (own hole + public board), so it leaks nothing.
      let equity;
      if (isSelf && !p.folded && !isShowdown && liveOpponents >= 1 && p.hole?.length === 2) {
        const e = heroEquity(
          p.hole,
          s.board,
          liveOpponents,
          { trials: 500, wildRanks: s.config.variant?.wildRanks || [] }
        );
        if (e != null) equity = Math.round(e * 100);
      }

      return {
        seat: p.seat,
        userId: p.userId,
        name: p.name,
        isBot: p.isBot,
        stack: p.stack,
        bet: p.bet,
        committed: p.committed,
        folded: p.folded,
        allIn: p.allIn,
        lastAction: p.lastAction,
        revealed: p.revealed,
        // Show the made-hand label exactly when the viewer may see the cards
        // (self on every street; opponents only when legitimately revealed).
        handLabel: showHole ? p.handLabel : undefined,
        equity, // win % (0..100) — present only on the viewer's own player
        hole: showHole ? p.hole.map(cardCode) : [null, null],
        peekedCard: isSelf && p.peekedCard ? cardCode(p.peekedCard) : undefined,
      };
    });

    return {
      handId: s.handId,
      handNo: s.handNo,
      street: s.street,
      button: s.button,
      board: s.board.map(cardCode),
      players,
      currentBet: s.currentBet,
      minRaise: s.minRaise,
      toActSeat: isShowdown ? -1 : s.players[s.toActPos]?.seat ?? -1,
      pots: s.pots,
      potTotal: s.players.reduce((a, p) => a + p.committed, 0),
      powersUsed: s.powersUsed,
      swapWindow: s.swapWindow,
      runningOut: !!s.runningOut,   // all-in: remaining board cards still arriving
      // This hand's action-by-action log (seat, street, action, amount) so the
      // Log tab can render a readable play-by-play. Safe to expose: it's the
      // public betting actions everyone at the table already sees.
      actions: this.log.map((r) => ({ seat: r.seat, street: r.street, action: r.action, amount: r.amount })),
      winners: s.winners,
      endedByFold: s.endedByFold,
      rngProof: { seed: isShowdown ? s.rng.seed : undefined, hash: s.rng.hash },
      config: {
        rated: s.config.rated,
        rulesetId: s.config.rulesetId,
        format: s.config.format,
        variant: s.config.variant,
        powers: s.config.powers,
        winningsVisibility: s.config.winningsVisibility,
        buyIn: s.config.buyIn,
        rebuy: s.config.rebuy,
      },
    };
  }

  buildHandHistory() {
    const s = this.state;
    return {
      handId: s.handId,
      roomId: s.roomId,
      handNo: s.handNo,
      configSnapshot: this.config,
      actions: this.log,
      board: s.board.map(cardCode),
      revealedHoles: Object.fromEntries(
        s.players.filter((p) => !p.folded).map((p) => [p.seat, p.hole.map(cardCode)])
      ),
      winners: s.winners,
      potBreakdown: s.pots,
      rngProof: s.rng,
      powersUsed: s.powersUsed,
      players: s.players.map((p) => ({
        seat: p.seat, userId: p.userId, name: p.name, isBot: p.isBot,
        hole: p.hole.map(cardCode), startStack: p.startStack, endStack: p.stack,
        committed: p.committed, folded: p.folded, handLabel: p.handLabel,
      })),
    };
  }
}
