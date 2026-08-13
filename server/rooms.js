// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — Room manager (authoritative, PRD §4.1, §5, §7)
// One Room wraps a PokerEngine, a seat roster, spectators, turn clocks, bots,
// and the async grading hook. Broadcasts redacted state per connection.
// ═══════════════════════════════════════════════════════════════════════════

import { PokerEngine } from '../src/domain/engine.js';
import { decideBotAction, botThinkMs } from '../src/domain/bot.js';
import { defaultRoomConfig } from '../src/domain/constants.js';
import { updateUser } from './store.js';

const BOT_NAMES = ['Nova', 'Orion', 'Vega', 'Lyra', 'Atlas', 'Rhea', 'Cass', 'Juno'];

// Card {rank,suit} → display object for the home stat card.
const SUIT_SYM = ['♠', '♥', '♦', '♣'];
const RANK_LABEL = { 14: 'A', 13: 'K', 12: 'Q', 11: 'J' };
function cardDisplay(c) {
  if (!c) return null;
  return { rank: RANK_LABEL[c.rank] || String(c.rank), suit: SUIT_SYM[c.suit], red: c.suit === 1 || c.suit === 2 };
}

let roomSeq = 1;

export class Room {
  constructor(config, meta = {}) {
    this.id = meta.id || `room_${(roomSeq++).toString(36)}${Date.now().toString(36).slice(-4)}`;
    this.config = { ...defaultRoomConfig(), ...config, roomId: this.id };
    this.name = meta.name || 'Moon Table';
    this.hostId = meta.hostId || 'server';
    this.source = meta.source || 'player';
    this.state = 'lobby'; // lobby | active | paused | closed
    this.createdAt = Date.now();

    this.seats = Array.from({ length: this.config.maxSeats }, (_, i) => ({
      index: i, seat: i, occupant: null, stack: 0,
      status: 'empty', connection: 'disconnected',
    }));
    this.spectators = new Map(); // userId -> connection
    this.connections = new Map(); // userId -> { ws, name }
    this.engine = new PokerEngine(this.config);

    this.turnTimer = null;
    this.betweenHandTimer = null;
    this.runoutTimer = null;     // dedicated to the all-in board run-out (never shared)
    this.deadlineAt = 0;
    this.handHistories = [];
    this.chat = [];
    this.onGrade = null; // set by server: (handHistory, room) => void
    this.onEmpty = null; // set by server: (room) => void
    this.startedAt = null;

    if (this.config.botFill?.enabled) this._seatBots(this.config.botFill.count, this.config.botFill.difficulty);
  }

  // ── Roster ────────────────────────────────────────────────────────────────
  _seatBots(count, difficulty) {
    let seated = 0;
    for (const seat of this.seats) {
      if (seated >= count) break;
      if (seat.occupant) continue;
      const name = BOT_NAMES[seat.index % BOT_NAMES.length];
      seat.occupant = { userId: `bot_${this.id}_${seat.index}`, botId: `bot_${seat.index}`, isBot: true, difficulty, name };
      seat.stack = this.config.buyIn.startingStack;
      seat.status = 'sitting-in';
      seat.connection = 'connected';
      seat.buyInsUsed = 1;   // bots also start on their first buy-in
      seated++;
    }
  }

  // Fresh stack granted on a re-buy — configured amount, but never above the
  // table's max buy-in, and at least the starting stack. Same for bots & humans.
  _rebuyStack() {
    const b = this.config.buyIn || {};
    const want = this.config.rebuy?.amount ?? b.startingStack ?? 1500;
    const max = b.max ?? want;
    return Math.min(max, Math.max(b.startingStack ?? 0, want));
  }

  occupiedSeats() { return this.seats.filter((s) => s.occupant); }
  humanCount() { return this.occupiedSeats().filter((s) => !s.occupant.isBot).length; }
  openSeatIndex() { const s = this.seats.find((x) => !x.occupant); return s ? s.index : -1; }

  addConnection(userId, name, ws) { this.connections.set(userId, { ws, name }); }
  removeConnection(userId) {
    this.connections.delete(userId);
    this.spectators.delete(userId);
    const seat = this.seats.find((s) => s.occupant && s.occupant.userId === userId && !s.occupant.isBot);
    if (seat) {
      const inLiveHand = this.state === 'active' && this.engine.state
        && this.engine.state.street !== 'showdown'
        && this.engine.state.players.some((p) => p.seat === seat.index && !p.folded);
      if (inLiveHand) {
        // Keep them in this hand (clock auto-folds), but don't deal them the next one.
        seat.connection = 'disconnected';
        seat.status = 'sitting-out';
        seat._vacateAfterHand = true;
      } else {
        // Not in a live hand → free the seat so it never stalls the table.
        seat.occupant = null; seat.stack = 0; seat.status = 'empty'; seat.connection = 'disconnected';
      }
    }
    if (this.humanCount() === 0 && this.onEmpty) this.onEmpty(this);
  }

  takeSeat(userId, name, seatIndex, buyIn) {
    let seat = seatIndex != null ? this.seats[seatIndex] : this.seats.find((s) => !s.occupant);
    if (!seat || seat.occupant) return { ok: false, error: 'seat taken' };
    const stack = Math.max(this.config.buyIn.min, Math.min(buyIn || this.config.buyIn.startingStack, this.config.buyIn.max));
    seat.occupant = { userId, name, isBot: false };
    seat.stack = stack;
    seat.status = 'sitting-in';
    seat.connection = 'connected';
    seat.buyInsUsed = 1;   // sitting down is their first buy-in
    // Kick off play if enough players and idle.
    if (this.state === 'lobby' && this.occupiedSeats().length >= 2) this._maybeStartHand();
    return { ok: true };
  }

  leaveSeat(userId) {
    const seat = this.seats.find((s) => s.occupant && s.occupant.userId === userId);
    if (seat) { seat.occupant = null; seat.stack = 0; seat.status = 'empty'; }
  }

  // Sit out for the next N hands (1–5). The player keeps their seat and their
  // whole stack — _seatsForEngine() only deals in 'sitting-in' seats, so a
  // sitting-out player is never dealt cards, never posts blinds, and never runs
  // a turn clock. They rejoin automatically once the counter hits zero (handled
  // in _endHand). If they're currently in a live hand, the flag takes effect
  // from the NEXT hand — this hand plays out normally.
  sitOut(userId, hands) {
    const seat = this.seats.find((s) => s.occupant && s.occupant.userId === userId && !s.occupant.isBot);
    if (!seat || seat.status === 'busted' || seat.status === 'empty') return { ok: false, error: 'not seated' };
    const n = Math.max(1, Math.min(5, Math.floor(Number(hands) || 1)));
    seat._sitOutHands = n;
    // If not mid-hand, drop to sitting-out immediately so the next deal skips them.
    const inLiveHand = this.state === 'active' && this.engine.state
      && this.engine.state.street !== 'showdown'
      && this.engine.state.players.some((p) => p.seat === seat.index && !p.folded);
    if (!inLiveHand) seat.status = 'sitting-out';
    this.broadcast();
    return { ok: true };
  }

  // Come back early — clear the sit-out and deal in from the next hand.
  sitIn(userId) {
    const seat = this.seats.find((s) => s.occupant && s.occupant.userId === userId && !s.occupant.isBot);
    if (!seat) return { ok: false, error: 'not seated' };
    seat._sitOutHands = 0;
    if (seat.status === 'sitting-out') seat.status = 'sitting-in';
    // A table that was idle (everyone was sitting out) can now resume.
    if (this.state === 'lobby') this._maybeStartHand();
    this.broadcast();
    return { ok: true };
  }

  // Re-buy: when a player has busted (stack 0) they can buy back in for a fresh
  // stack of REBUY_AMOUNT chips and rejoin from the next hand. Each rebuy bumps
  // their per-seat buyInsUsed counter, which the UI shows. Only allowed while
  // busted (or, defensively, at a truly empty stack) and never mid-hand for them.
  rebuy(userId) {
    if (this.config.rebuy?.allowed === false) return { ok: false, error: 'rebuys disabled' };
    const seat = this.seats.find((s) => s.occupant && s.occupant.userId === userId && !s.occupant.isBot);
    if (!seat) return { ok: false, error: 'not seated' };
    if (seat.status !== 'busted' && seat.stack > 0) return { ok: false, error: 'still have chips' };
    // Don't top up a stack that's currently committed in a live hand.
    const inLiveHand = this.state === 'active' && this.engine.state
      && this.engine.state.street !== 'showdown'
      && this.engine.state.players.some((p) => p.seat === seat.index && !p.folded && p.stack > 0);
    if (inLiveHand) return { ok: false, error: 'finish the current hand first' };

    seat.stack = this._rebuyStack();
    seat.buyInsUsed = (seat.buyInsUsed || 0) + 1;
    seat.status = 'sitting-in';
    // Idle table (everyone was busted) can start again now that chips are back.
    if (this.state === 'lobby') this._maybeStartHand();
    this.broadcast();
    return { ok: true, buyInsUsed: seat.buyInsUsed, stack: seat.stack };
  }

  spectate(userId, name, ws) { this.spectators.set(userId, { ws, name }); }

  // ── Hand lifecycle ──────────────────────────────────────────────────────────
  _seatsForEngine() {
    // Only seat players who are sitting in (not sitting-out / disconnected).
    return this.occupiedSeats()
      .filter((s) => s.status === 'sitting-in')
      .map((s) => ({
        seat: s.index,
        userId: s.occupant.userId,
        name: s.occupant.name || (s.occupant.isBot ? `Bot ${s.index}` : 'Player'),
        isBot: s.occupant.isBot,
        difficulty: s.occupant.difficulty,
        stack: s.stack,
      }));
  }

  _maybeStartHand() {
    if (this.state === 'active') return;
    const seats = this._seatsForEngine().filter((s) => s.stack > 0);
    if (seats.length < 2) { this.state = 'lobby'; this.broadcast(); return; }
    this.startedAt = this.startedAt || Date.now();
    const st = this.engine.startHand(this._seatsForEngine());
    if (!st) { this.state = 'lobby'; this.broadcast(); return; }
    this.state = 'active';
    this.broadcast('handStarted');
    this._scheduleTurn();
  }

  _syncSeatsFromEngine() {
    // After a hand, write engine stacks back to seats; bust broke seats.
    for (const p of this.engine.state.players) {
      const seat = this.seats[p.seat];
      if (seat && seat.occupant) {
        seat.stack = p.stack;
        if (seat.stack <= 0) {
          if (this.config.rebuy?.allowed && seat.occupant.isBot) { seat.stack = this._rebuyStack(); seat.buyInsUsed = (seat.buyInsUsed || 1) + 1; }
          else seat.status = 'busted';
        }
      }
    }
    // Vacate seats whose human left mid-hand (they finished this hand, now go).
    for (const seat of this.seats) {
      if (seat._vacateAfterHand) { seat.occupant = null; seat.stack = 0; seat.status = 'empty'; seat._vacateAfterHand = false; }
    }
    // Sit-out bookkeeping. A seat with a pending counter is put into 'sitting-out'
    // (so the NEXT hand skips them) and burns one hand off the counter for each
    // hand they actually miss. When it reaches zero they auto-return to play.
    for (const seat of this.seats) {
      if (!seat.occupant || seat.occupant.isBot) continue;
      if ((seat._sitOutHands || 0) <= 0) continue;
      if (seat.status === 'sitting-out') {
        // They just missed a hand → count it down; return them when it hits zero.
        seat._sitOutHands -= 1;
        if (seat._sitOutHands <= 0 && seat.status !== 'busted') seat.status = 'sitting-in';
      } else if (seat.status === 'sitting-in') {
        // Requested sit-out while in a live hand: that hand just finished; start
        // sitting out from the next deal (this hand didn't count against N).
        seat.status = 'sitting-out';
      }
    }
  }

  _scheduleTurn(overrideMs = null) {
    clearTimeout(this.turnTimer);
    const s = this.engine.state;
    if (!s || s.street === 'showdown') return this._endHand();
    const pos = s.toActPos;
    const player = s.players[pos];
    if (!player) return;
    const seconds = this.config.turnSeconds || 30;
    const ms = overrideMs != null ? Math.max(500, overrideMs) : seconds * 1000;
    this.deadlineAt = Date.now() + ms;

    if (player.isBot) {
      // A bot's think time is capped so it never outlasts the (possibly shortened)
      // deadline — keeps the enforced clock and the shown clock in sync.
      this.turnTimer = setTimeout(() => this._botAct(player.seat), Math.min(botThinkMs(player.difficulty), ms));
    } else {
      // Human clock: on timeout auto-check else auto-fold (PRD §3.4).
      this.turnTimer = setTimeout(() => {
        const cur = this.engine.state;
        if (!cur || cur.street === 'showdown') return;
        const cp = cur.players[cur.toActPos];
        if (!cp || cp.seat !== player.seat) return;
        const toCall = cur.currentBet - cp.bet;
        this.act(player.seat, toCall > 0 ? 'fold' : 'check', 0);
      }, ms);
    }
    this.broadcast();
  }

  _botAct(seat) {
    const s = this.engine.state;
    if (!s || s.street === 'showdown') return;
    const cur = s.players[s.toActPos];
    if (!cur || cur.seat !== seat) return;
    const { action, amount } = decideBotAction(this.engine, seat);
    this.act(seat, action, amount);
  }

  act(seat, action, amount) {
    const res = this.engine.applyAction(seat, action, amount);
    if (!res.ok) return res;
    clearTimeout(this.turnTimer);
    const s = this.engine.state;
    if (s.street === 'showdown') this._endHand();
    else if (s.runningOut) {
      // All-in: everyone's committed, no more actions. Deal the remaining board
      // ONE street at a time on a timer so the cards visibly fall before the
      // winner is shown — instead of jumping straight to showdown.
      this.broadcast('actionApplied');
      this._runOutBoard();
    } else { this.broadcast('actionApplied'); this._scheduleTurn(); }
    return res;
  }

  // Pace an all-in run-out: reveal the current board, then deal each remaining
  // street after a beat so the deal animation FINISHES on the client before the
  // next street lands, and only settle (show the winner) once the river is out.
  // Uses its OWN dedicated timer (never the shared betweenHandTimer) so nothing
  // else can accidentally cancel a mid-flight run-out and strand the hand. A
  // watchdog force-settles if a step ever fails to advance the board, so the
  // table can never hang with runningOut=true and no scheduled step.
  _runOutBoard() {
    clearTimeout(this.turnTimer);
    clearTimeout(this.runoutTimer);
    // Client cadence: flop ≈ 3 cards × ~260ms stagger + ~900ms animation ≈ 1.9s;
    // a single turn/river card ≈ ~1.15s animation + shake ≈ 1.5s. Add headroom.
    const delayForBoard = (n) => (n >= 3 ? 2100 : 1550);
    const tick = () => {
      const s = this.engine.state;
      if (!s || s.street === 'showdown') return;   // already settled elsewhere
      const before = s.board.filter(Boolean).length;
      let done;
      try {
        ({ done } = this.engine.runoutStep());
      } catch (e) {
        console.error('[room] runoutStep failed — force-settling:', e?.message || e);
        try { this.engine.forceSettle?.(); } catch {}
        this._endHand();
        return;
      }
      if (done || this.engine.state.street === 'showdown') { this._endHand(); return; }
      const after = this.engine.state.board.filter(Boolean).length;
      // Safety: if a step didn't advance the board AND didn't settle, don't loop
      // forever — settle now so the pot is always awarded.
      if (after <= before) {
        console.warn('[room] run-out stalled (no new card) — force-settling');
        try { this.engine.forceSettle?.(); } catch {}
        this._endHand();
        return;
      }
      this.broadcast('actionApplied');   // new street on the board → client animates
      this.runoutTimer = setTimeout(tick, delayForBoard(after <= 3 ? 3 : 1));
    };
    // First beat lets the flop that arrived with the all-in finish animating
    // before the turn lands.
    this.runoutTimer = setTimeout(tick, delayForBoard(this.engine.state.board.filter(Boolean).length));
  }

  usePower(seat, type, targets) {
    const res = this.engine.usePower(seat, type, targets);
    if (res.ok) {
      // Time Steal shaves the current actor's clock — reschedule the ACTUAL timer
      // (not just the shown deadline) so the auto-fold fires at the new time too.
      // BUT only while there's genuinely a live turn to steal: if the hand has
      // already settled (showdown / between hands), rescheduling would re-enter
      // _scheduleTurn's showdown branch and wrongly fire _endHand a second time.
      if (type === 'timeSteal') {
        const s = this.engine.state;
        if (this.state === 'active' && s && s.street !== 'showdown' && s.toActPos >= 0) {
          const remaining = Math.max(3000, (this.deadlineAt - Date.now()) - 15000);
          this._scheduleTurn(remaining);
        } else {
          this.broadcast('powerUsed');   // nothing to reschedule — just relay
        }
      } else {
        this.broadcast('powerUsed');
      }
    }
    return res; // { ok, state, info } — info is relayed to the acting player
  }

  // A player voluntarily reveals their own hole cards (show at showdown / flex).
  showCards(seat) {
    const res = this.engine.showCards(seat);
    if (res.ok) this.broadcast('cardsShown');
    return res;
  }

  // After a hand settles, record each seated human's result to their profile:
  // their real hole cards, whether they won, the net amount, and their hand name
  // — plus keep their win streak (increment on a win, reset to 0 on a loss).
  _recordHandResults() {
    const s = this.engine.state;
    if (!s || !Array.isArray(s.winners)) return;
    const winnerSeats = new Set(s.winners.map((w) => w.seat));
    const wonAmountBySeat = {};
    s.winners.forEach((w) => { wonAmountBySeat[w.seat] = (wonAmountBySeat[w.seat] || 0) + w.amount; });

    for (const p of s.players) {
      const seat = this.seats.find((x) => x.index === p.seat);
      const occ = seat?.occupant;
      if (!occ || occ.isBot) continue; // humans only
      const won = winnerSeats.has(p.seat);
      // Net chips this hand: (won share) − (committed this hand). startStack−stack
      // is what they lost overall; for a winner it nets to their profit.
      const net = won ? (wonAmountBySeat[p.seat] || 0) - (p.startStack - p.stack) : (p.stack - p.startStack);
      const amount = Math.abs(Math.round(net));
      const cards = (p.hole || []).map(cardDisplay).filter(Boolean);
      try {
        updateUser(occ.userId, (u) => {
          u.lastHand = { name: p.handLabel || (won ? 'Winner' : 'Folded'), won, amount, cards, at: Date.now() };
          u.stats = u.stats || {};
          u.stats.handsPlayed = (u.stats.handsPlayed || 0) + 1;
          if (won) {
            u.stats.handsWon = (u.stats.handsWon || 0) + 1;
            u.stats.winStreak = (u.stats.winStreak || 0) + 1;
          } else {
            u.stats.winStreak = 0;
          }
        });
      } catch { /* store not critical to the live loop */ }
    }
  }

  _endHand() {
    clearTimeout(this.turnTimer);
    clearTimeout(this.runoutTimer);   // run-out (if any) is finished now
    // Idempotency guard: settling the SAME hand twice would double-count stats,
    // duplicate the history, and re-trigger grading. Record which hand we've
    // already ended and bail on a repeat.
    const hid = this.engine.state?.handId;
    if (hid != null && this._endedHandId === hid) return;
    this._endedHandId = hid;
    this.broadcast('showdown');
    this._recordHandResults();
    const history = this.engine.buildHandHistory();
    this.handHistories.push(history);
    if (this.handHistories.length > 50) this.handHistories.shift();
    // Async grading (PRD §5, §8.3) — off the realtime loop. Never let a grade
    // error become an unhandled rejection (it would vanish silently).
    if (this.onGrade) {
      Promise.resolve()
        .then(() => this.onGrade(history, this))
        .catch((e) => console.error('[room] grading failed:', e?.message || e));
    }
    this._syncSeatsFromEngine();
    // Next hand after a showdown beat.
    clearTimeout(this.betweenHandTimer);
    this.betweenHandTimer = setTimeout(() => {
      this.state = 'lobby';
      this._maybeStartHand();
    }, 4200);
  }

  addChat(userId, name, text, scope = 'table') {
    const msg = { id: `c${Date.now()}${Math.random().toString(36).slice(2, 6)}`, roomId: this.id, sender: name || userId, senderId: userId, scope, text: text.slice(0, 500), timestamp: Date.now() };
    this.chat.push(msg);
    if (this.chat.length > 100) this.chat.shift();
    this.broadcastRaw({ t: 'chat', msg });
  }

  // ── Broadcasting (redacted per recipient, PRD §7) ───────────────────────────
  publicMeta() {
    return {
      id: this.id, name: this.name, hostId: this.hostId, source: this.source,
      state: this.state, createdAt: this.createdAt,
      rated: this.config.rated, rulesetId: this.config.rulesetId, format: this.config.format,
      maxSeats: this.config.maxSeats,
      seatsTaken: this.occupiedSeats().length,
      humans: this.humanCount(),
      powers: this.config.powers,
      variant: { name: this.config.variant.name, smallBlind: this.config.variant.smallBlind, bigBlind: this.config.variant.bigBlind, wildRanks: this.config.variant.wildRanks },
      av: this.config.av,
      spectators: this.config.spectators,
    };
  }

  snapshotFor(userId) {
    const isSpectator = this.spectators.has(userId) && !this.seats.some((s) => s.occupant && s.occupant.userId === userId);
    const redacted = this.engine.state
      ? this.engine.redactFor(userId, {
          spectator: isSpectator ? this.config.spectators.holeCards : undefined,
        })
      : null;
    return {
      t: 'roomState',
      room: {
        id: this.id, name: this.name, state: this.state,
        config: this.config,
        seats: this.seats.map((s) => ({
          index: s.index, status: s.status, stack: s.stack,
          connection: s.connection,
          sitOutHands: s._sitOutHands || 0,
          buyInsUsed: s.buyInsUsed || 0,
          occupant: s.occupant ? { userId: s.occupant.userId, name: s.occupant.name, isBot: s.occupant.isBot } : null,
        })),
        spectatorCount: this.spectators.size,
      },
      game: redacted,
      deadlineAt: this.deadlineAt,
      turnSeconds: this.config.turnSeconds,
      chat: this.chat.slice(-40),
      you: userId,
    };
  }

  broadcast(event) {
    for (const [userId, { ws }] of this.connections) {
      if (ws.readyState !== 1) continue;
      const snap = this.snapshotFor(userId);
      if (event) snap.event = event;
      ws.send(JSON.stringify(snap));
    }
    for (const [userId, { ws }] of this.spectators) {
      if (this.connections.has(userId) || ws.readyState !== 1) continue;
      const snap = this.snapshotFor(userId);
      if (event) snap.event = event;
      ws.send(JSON.stringify(snap));
    }
  }

  broadcastRaw(obj) {
    const payload = JSON.stringify(obj);
    for (const [, { ws }] of this.connections) if (ws.readyState === 1) ws.send(payload);
    for (const [uid, { ws }] of this.spectators) if (!this.connections.has(uid) && ws.readyState === 1) ws.send(payload);
  }

  close() {
    clearTimeout(this.turnTimer);
    clearTimeout(this.betweenHandTimer);
    clearTimeout(this.runoutTimer);
    this.state = 'closed';
  }
}
