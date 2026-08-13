'use client';

// ═══════════════════════════════════════════════════════════════════════════
// RedTable — pixel-faithful React rebuild of the "Straight Flush – Red" mockup,
// driven entirely by LIVE server-authoritative state (game / room / you) and
// the shared action + power callbacks. No hardcoded players, pot, cards, or
// timer: every value below is derived from props so it stays truthful for every
// hand. Visuals (felt gradient, seat rings, chip stacks, countdown ring, action
// bar, self-cam slot) match the mockup 1:1. All classes are `rt-` namespaced and
// styles are injected inline so the file is self-contained and cannot collide
// with the existing table CSS.
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useMemo, useRef, useState } from 'react';
import { SeatVideo, useLocalAV } from './TableVideo';
import { POWER_META } from '../../domain/constants';
import {
  playDeal, playFlip, playShuffle, playHover, playFold, playCheck, playCall, playRaise, playBet, playAllIn,
  playTurn, playWin, isMuted, toggleMuted, preloadTableSounds,
} from '../../lib/tableSounds';

// The mockup canvas is authored at this fixed size and scaled to fit the stage.
const BASE_W = 1300;
const BASE_H = 955;

// Suit glyphs + the exact colors used in the mockup (spades/clubs dark, hearts/
// diamonds red). Card codes from the engine look like "card_AS" / "card_10H".
const SUIT = {
  S: { g: '♠', c: '#16161f' },
  C: { g: '♣', c: '#16161f' },
  H: { g: '♥', c: '#e5484d' },
  D: { g: '♦', c: '#e5484d' },
};

function parseCard(code) {
  if (!code) return null;
  const body = String(code).replace('card_', '');
  const suitCh = body.slice(-1).toUpperCase();
  const rank = body.slice(0, -1);
  const suit = SUIT[suitCh] || SUIT.S;
  return { rank, glyph: suit.g, color: suit.c };
}

function fmt(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString('en-US');
}

// Smoothly tween a number toward its target so the pot/stack "rolls up" instead
// of snapping. Uses rAF; falls back to the raw value if timing isn't available.
function useCountUp(target, ms = 600) {
  const [val, setVal] = useState(target);
  const valRef = useRef(target);           // always the currently-displayed value
  const rafRef = useRef(0);
  const startRef = useRef(0);
  useEffect(() => {
    // Tween from whatever is CURRENTLY on screen (valRef), so a target that
    // changes mid-animation continues smoothly instead of snapping from a stale
    // start value.
    const from = valRef.current;
    if (from === target) return;
    cancelAnimationFrame(rafRef.current);
    startRef.current = 0;
    const step = (t) => {
      if (!startRef.current) startRef.current = t;
      const p = Math.min(1, (t - startRef.current) / ms);
      const eased = 1 - Math.pow(1 - p, 3);              // ease-out cubic
      const cur = Math.round(from + (target - from) * eased);
      valRef.current = cur;
      setVal(cur);
      if (p < 1) rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, ms]);
  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);
  return val;
}

// A short status pill per seat, mirroring the mockup's "Called / Raised / Folded
// / Checked" chips — but computed from the player's real last action / state.
function statusPill(p, isTurn) {
  if (!p) return null;
  if (p.folded) return { text: 'Folded', color: '#ff6a72', bg: '#221420', bd: 'rgba(255,106,114,.28)' };
  if (isTurn) return { text: 'To act', color: '#3ddc97', bg: '#122318', bd: 'rgba(61,220,151,.28)' };
  const a = (p.lastAction || '').toLowerCase();
  if (a.startsWith('rais') || a.startsWith('bet') || a.includes('all')) return { text: cap(p.lastAction), color: '#3ddc97', bg: '#122318', bd: 'rgba(61,220,151,.28)' };
  if (a.startsWith('call')) return { text: 'Called', color: '#8b9dff', bg: '#191a2e', bd: 'rgba(139,157,255,.25)' };
  if (a.startsWith('check')) return { text: 'Checked', color: '#c9cbe0', bg: '#191a2e', bd: 'rgba(255,255,255,.12)' };
  if (a) return { text: cap(p.lastAction), color: '#c9cbe0', bg: '#191a2e', bd: 'rgba(255,255,255,.12)' };
  return null;
}
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

// Seat ring gradients cycle so each seat reads distinctly, like the mockup.
const AVATAR_GRADIENTS = [
  'radial-gradient(circle at 50% 40%,#9b7cff,#6a4ad6)',
  'radial-gradient(circle at 50% 40%,#ffd24a,#f0a726)',
  'radial-gradient(circle at 50% 40%,#4ae09b,#219f66)',
  'radial-gradient(circle at 50% 40%,#ff7a45,#e8451f)',
  'radial-gradient(circle at 50% 40%,#6ab0ff,#2f6fd0)',
  'radial-gradient(circle at 50% 40%,#ff8fb0,#d84f7f)',
  'radial-gradient(circle at 50% 40%,#7cf0e0,#2fb8a6)',
  'radial-gradient(circle at 50% 40%,#c69bff,#8a4fd6)',
  'radial-gradient(circle at 50% 40%,#ffc06a,#e07a1f)',
];

// ── Table felt themes (red / green / purple) ────────────────────────────────
// Recolors the felt + ambient glow to match the lobby's red/green/purple toggle
// (persisted in localStorage under `sf_theme`, set by the home screen THEMES).
// Purple is the original mockup look; red/green mirror the same aurora accents.
const TABLE_THEMES = {
  red: {
    dot: '#e8734a',
    rootA: '#1b0d12', rootB: '#120709',
    feltGlow: 'rgba(232,120,80,.55)', feltA: '#4a1c26', feltB: '#26101a',
    rim: 'rgba(240,150,120,.42)', shadow: 'rgba(232,110,80,.55)', glowTop: 'rgba(230,100,60,.42)',
  },
  green: {
    dot: '#4ade8a',
    rootA: '#0a1712', rootB: '#060f0b',
    feltGlow: 'rgba(74,222,138,.48)', feltA: '#123a2a', feltB: '#0b2118',
    rim: 'rgba(140,235,180,.42)', shadow: 'rgba(70,210,140,.52)', glowTop: 'rgba(52,211,153,.40)',
  },
  purple: {
    dot: '#b79bff',
    rootA: '#150e26', rootB: '#0b0716',
    feltGlow: 'rgba(150,116,255,.52)', feltA: '#2a2350', feltB: '#161230',
    rim: 'rgba(180,160,255,.40)', shadow: 'rgba(150,110,240,.55)', glowTop: 'rgba(160,120,255,.44)',
  },
};
const THEME_ORDER = ['red', 'green', 'purple'];

function readTheme() {
  try { const t = localStorage.getItem('sf_theme'); if (t && TABLE_THEMES[t]) return t; } catch {}
  return 'purple';
}

// The mockup's five fixed non-hero seat anchors, taken directly from its pixel
// positions on the 1300×955 canvas (seat container top/left → % of BASE):
//   Ava top-center 50%,58px · Tom upper-left 252,88 · Joe upper-right 1048,88
//   Max lower-left 142,402 · Sam lower-right 1158,402. Hero renders bottom-center.
const SAT_ANCHORS = [
  { leftPx: 650, topPx: 58, size: 160 },   // top center  (Ava)
  { leftPx: 252, topPx: 88, size: 160 },   // upper-left  (Tom)
  { leftPx: 1048, topPx: 88, size: 160 },  // upper-right (Joe)
  { leftPx: 142, topPx: 402, size: 160 },  // lower-left  (Max)
  { leftPx: 1158, topPx: 402, size: 160 }, // lower-right (Sam)
  // extras only used if a table ever seats more than 6 (kept off the felt edges)
  { leftPx: 430, topPx: 76, size: 150 },
  { leftPx: 870, topPx: 76, size: 150 },
  { leftPx: 78, topPx: 286, size: 150 },
  { leftPx: 1222, topPx: 286, size: 150 },
];

export default function RedTable({
  game,
  room,
  youSeat,
  deadlineAt = 0,
  turnSeconds = 30,
  onAct,
  onUsePower,           // (type, targets[]) → server usePower
  onShowCards,          // () → voluntarily reveal your own hole cards
  powerAck = null,      // { power, message, peekedCard?, newHole?, at } feedback
  heroCoins = null,     // account coin balance → the Your Bank chip badge
  onSitOut,             // (hands) → sit out for N hands (1–5)
  onSitIn,              // () → return to play early
  sittingOut = false,   // are you currently sitting out?
  sitOutHandsLeft = 0,  // hands remaining before you auto-return
  onLeaveRoom,          // () → leave the table entirely
  onLeaveSeat,          // () → stand up from your seat (keep watching)
  onOpenSettings,       // () → open the table settings panel
  onRebuy,              // () → buy back in for a fresh stack after busting
  isBusted = false,     // has your stack hit 0?
  buyInsUsed = 0,       // how many buy-ins you've taken (initial + rebuys)
}) {
  const stageRef = useRef(null);
  const [fit, setFit] = useState({ scale: 1, offX: 0, offY: 0 });
  const scale = fit.scale;
  const localAV = useLocalAV(); // { camOn, micOn, canCam, toggleCam, toggleMic } | null

  // Felt theme (red/green/purple) — initialised from the lobby's saved choice and
  // toggleable in-game via the dots top-right; persists back to the same key so
  // the lobby and table always agree. Also picks up changes made in other tabs.
  const [theme, setTheme] = useState(readTheme);
  const th = TABLE_THEMES[theme] || TABLE_THEMES.purple;
  const pickTheme = (name) => {
    if (!TABLE_THEMES[name]) return;
    playHover();
    setTheme(name);
    try { localStorage.setItem('sf_theme', name); } catch {}
  };
  useEffect(() => {
    const onStorage = (e) => { if (e.key === 'sf_theme' && e.newValue && TABLE_THEMES[e.newValue]) setTheme(e.newValue); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Scale the fixed-size canvas to fill the table area edge-to-edge. We scale to
  // the WIDTH so there's never a black gap on the left/right (the felt spreads
  // fully across, like the mockup). If filling the width would overflow the
  // height (very short/wide windows) we clamp to the height instead so the action
  // bar and seats never get cropped. The canvas is anchored top-left, so we
  // translate to CENTER whatever axis has leftover space.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const recompute = () => {
      const { width, height } = el.getBoundingClientRect();
      if (!width || !height) return;
      // Fill width, but don't let the canvas grow taller than the area.
      const fillWidth = width / BASE_W;
      const scale = (BASE_H * fillWidth <= height) ? fillWidth : height / BASE_H;
      const offX = Math.max(0, (width - BASE_W * scale) / 2);
      const offY = Math.max(0, (height - BASE_H * scale) / 2);
      setFit({ scale, offX, offY });
    };
    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Live countdown, ticking off the server deadline (not a fake loop). ──────
  // One persistent interval (not re-created every turn) that only advances `now`
  // while a deadline is active — avoids churning setInterval on each new deadline.
  const [now, setNow] = useState(() => Date.now());
  const deadlineRef = useRef(deadlineAt);
  deadlineRef.current = deadlineAt;
  useEffect(() => {
    const id = setInterval(() => { if (deadlineRef.current) setNow(Date.now()); }, 250);
    return () => clearInterval(id);
  }, []);

  // ── Community-card deal animation ──────────────────────────────────────────
  // Each board card "swirls" in from the deck and lands with a stagger. We track
  // how many board cards are currently *revealed*; when the server sends more
  // (flop = +3, turn/river = +1) we reveal them one-by-one on a timer, playing a
  // soft deal sound as each lands. Cards already on the board (e.g. after a page
  // refresh mid-hand) appear instantly — we only animate genuinely new ones.
  const board = game?.board || [];
  const dealtCount = board.filter(Boolean).length;
  const handId = game?.handId ?? game?.handNo ?? 0;

  const [revealed, setRevealed] = useState(0);   // how many board cards are shown
  const [animIndex, setAnimIndex] = useState(-1); // the card index mid-deal (for the class)
  const [shakeKey, setShakeKey] = useState(0);    // bumped when turn/river lands → table "earthquake"
  const prevRef = useRef({ handId: null, dealt: 0 });
  const timersRef = useRef([]);

  useEffect(() => {
    const prev = prevRef.current;
    // `cancelled` guards the timer callbacks so nested timers created INSIDE a
    // running timeout can't fire setState after this effect re-runs / unmounts
    // (they'd escape a plain array-clear otherwise — the old leak). Each run gets
    // a fresh flag; cleanup flips it and clears every tracked timer.
    let cancelled = false;
    const clearAll = () => { timersRef.current.forEach(clearTimeout); timersRef.current = []; };
    const track = (fn, ms) => { const id = setTimeout(() => { if (!cancelled) fn(); }, ms); timersRef.current.push(id); return id; };

    // New hand → reset (board cleared). Don't animate the empty board.
    if (prev.handId !== handId) {
      clearAll();
      if (prev.handId != null) playShuffle();
      prev.handId = handId;
      prev.dealt = dealtCount;
      setRevealed(dealtCount);   // whatever's already there shows instantly
      setAnimIndex(-1);
      return () => { cancelled = true; };
    }

    // Same hand, more cards than before → deal the new ones with a stagger.
    if (dealtCount > prev.dealt) {
      clearAll();
      const from = prev.dealt;
      const to = dealtCount;
      const newCount = to - from;
      // A whole flop (3 cards) arriving at once deals QUICKLY so it finishes
      // before the next street; a single turn/river card gets the full beat.
      const STEP = newCount >= 3 ? 260 : 340;
      for (let i = from; i < to; i++) {
        const delay = (i - from) * STEP;
        const isTurnRiver = i >= 3;
        const dealMs = isTurnRiver ? 1150 : 900;
        const landMs = isTurnRiver ? 640 : 500;
        track(() => {
          setRevealed(i + 1);
          setAnimIndex(i);
          track(() => {
            if (isTurnRiver) { playFlip(); setShakeKey((k) => k + 1); }
            else playDeal({ quick: newCount >= 3 });
          }, landMs);
          track(() => setAnimIndex((cur) => (cur === i ? -1 : cur)), dealMs);
        }, delay);
      }
      prev.dealt = dealtCount;
    } else if (dealtCount < prev.dealt) {
      prev.dealt = dealtCount;
      setRevealed(dealtCount);
    }

    return () => { cancelled = true; clearAll(); };
  }, [handId, dealtCount]);

  // Warm the audio sample cache once so the first deal/flip/win plays instantly.
  useEffect(() => { preloadTableSounds(); }, []);

  // Final safety: clear any residual deal timers on unmount.
  useEffect(() => () => { timersRef.current.forEach(clearTimeout); }, []);

  // Whole-table "earthquake" shake when the turn/river lands. Restart the CSS
  // animation cleanly each time by toggling the class off, forcing reflow, then on
  // — so a second shake plays even if the node never unmounts.
  const tableRef = useRef(null);
  useEffect(() => {
    if (!shakeKey) return;                 // skip the initial mount
    const el = tableRef.current;
    if (!el) return;
    el.classList.remove('rt-table--shake');
    void el.offsetWidth;                   // reflow → lets the animation replay
    el.classList.add('rt-table--shake');
    const done = () => el.classList.remove('rt-table--shake');
    el.addEventListener('animationend', done, { once: true });
    return () => el.removeEventListener('animationend', done);
  }, [shakeKey]);

  const engineBySeat = useMemo(() => {
    const m = {};
    (game?.players || []).forEach((p) => { m[p.seat] = p; });
    return m;
  }, [game]);

  const seats = room?.seats || [];
  const occupiedRaw = seats.filter((s) => s.occupant);
  // Rotate so the hero (your seat) is first → renders bottom-center.
  const youPos = occupiedRaw.findIndex((s) => s.index === youSeat);
  const ordered = youPos > 0
    ? [...occupiedRaw.slice(youPos), ...occupiedRaw.slice(0, youPos)]
    : occupiedRaw;

  const hero = youPos >= 0 ? ordered[0] : null;
  const satellites = youPos >= 0 ? ordered.slice(1) : ordered;

  const heroP = hero ? engineBySeat[hero.index] : null;
  const potTotal = game?.potTotal || 0;
  const potShown = useCountUp(potTotal, 550);   // pot number rolls up smoothly

  // Winners (for showdown "+chips" flourishes), by seat.
  const winnersBySeat = {};
  (game?.winners || []).forEach((w) => { winnersBySeat[w.seat] = (winnersBySeat[w.seat] || 0) + w.amount; });

  // Screen position (in canvas px) of each occupied seat, so the pot chips can
  // fly to the winner. Satellites sit at their fixed anchors; the hero sits
  // bottom-centre. Coordinates are relative to the pot's centre (~650, 430).
  const POT_X = 650, POT_Y = 430;
  const seatPos = {};
  satellites.forEach((seat, i) => {
    const a = SAT_ANCHORS[i] || SAT_ANCHORS[SAT_ANCHORS.length - 1];
    // anchor is the seat container's top-centre; the avatar centre is ~ +size/2 down.
    seatPos[seat.index] = { x: a.leftPx, y: a.topPx + a.size / 2 };
  });
  if (hero) seatPos[hero.index] = { x: 650, y: 690 }; // hero cards / bottom-centre

  const isShowdown = game?.street === 'showdown';
  // Re-buy chip amount from the table config (clamped like the server), so the
  // busted overlay shows the real number rather than a hardcoded literal.
  const rebuyAmount = (() => {
    const b = game?.config?.buyIn || {};
    const want = game?.config?.rebuy?.amount ?? b.startingStack ?? 10000;
    const max = b.max ?? want;
    return Math.min(max, Math.max(b.startingStack ?? 0, want));
  })();
  const winnerList = (game?.winners || []).map((w) => {
    const p = engineBySeat[w.seat];
    const occ = seats.find((s) => s.index === w.seat)?.occupant;
    return {
      seat: w.seat,
      name: occ?.name || `Seat ${w.seat}`,
      isBot: occ?.isBot,
      amount: w.amount,
      hand: w.hand || p?.handLabel,
      hole: p?.hole || [],
      byFold: game?.endedByFold,
      pos: seatPos[w.seat] || { x: POT_X, y: POT_Y },
    };
  });
  const primaryWinner = winnerList[0] || null;

  // Timer maths for whoever is currently to act.
  const toActSeat = game?.toActSeat;
  const secsLeft = deadlineAt ? Math.max(0, Math.ceil((deadlineAt - now) / 1000)) : null;
  const total = turnSeconds || 30;
  const ringLen = 528; // 2πr for r=84 in the mockup ring
  const ringOffset = secsLeft != null ? (ringLen * (total - secsLeft) / total) : ringLen;
  const timerText = secsLeft != null ? `0:${String(Math.min(secsLeft, 99)).padStart(2, '0')}` : '';

  const wild = (game?.config?.variant?.wildRanks?.length || 0) > 0;
  const isMyTurn = toActSeat === youSeat && game?.street !== 'showdown';

  // ── Event sounds: chime when it becomes YOUR turn; shimmer when YOU win. ────
  const wasMyTurnRef = useRef(false);
  useEffect(() => {
    if (isMyTurn && !wasMyTurnRef.current) playTurn();
    wasMyTurnRef.current = isMyTurn;
  }, [isMyTurn]);

  const youWon = youSeat != null && (winnersBySeat[youSeat] || 0) > 0;
  const hasWinner = (game?.winners || []).length > 0 && isShowdown;
  const wonHandRef = useRef(null);
  useEffect(() => {
    // Play the win fanfare once per hand when a winner is decided — for ANY
    // winner (so every showdown has a payoff), a touch louder when it's you.
    if (hasWinner && wonHandRef.current !== handId) {
      playWin(youWon ? 1 : 0.7);
      wonHandRef.current = handId;
    }
    if (!isShowdown) wonHandRef.current = null; // reset for the next hand
  }, [hasWinner, youWon, handId, isShowdown]);

  // Hero action affordances (drives the Fold / Raise / Check bar + raise dialer).
  const toCall = heroP ? Math.max(0, (game.currentBet || 0) - (heroP.bet || 0)) : 0;
  const canCheck = toCall === 0;
  const minRaiseTotal = (game?.currentBet || 0) + (game?.minRaise || game?.config?.variant?.bigBlind || 20);
  const maxTotal = heroP ? heroP.bet + heroP.stack : 0;        // all-in ceiling
  const canRaise = maxTotal > (game?.currentBet || 0);

  // Raise amount the dialer is set to; clamp to [minRaise, allIn] during render.
  const [rawRaise, setRawRaise] = useState(minRaiseTotal);
  const raiseTo = Math.min(Math.max(minRaiseTotal, rawRaise), maxTotal || minRaiseTotal);
  const [dialerOpen, setDialerOpen] = useState(false);
  // The dialer only renders while it's our turn (see the render guard below), so
  // no effect is needed to force-close it.
  const potFrac = (f) => setRawRaise(
    Math.min(maxTotal, Math.max(minRaiseTotal, Math.round(((game.currentBet || 0) + potTotal * f) / 10) * 10))
  );

  // ── Action handlers with poker-authentic sound. The chip-stack sound for a
  //    raise scales with how big the raise is relative to your remaining stack. ─
  const raiseIntensity = (amount) => {
    const span = Math.max(1, maxTotal - minRaiseTotal);
    return Math.min(1, Math.max(0, (amount - minRaiseTotal) / span));
  };
  const doFold = () => { if (!isMyTurn) return; playFold(); onAct?.('fold'); };
  const doCheckOrCall = () => {
    if (!isMyTurn) return;
    if (canCheck) { playCheck(); onAct?.('check'); }
    else { playCall(); onAct?.('call'); }
  };
  const doConfirmRaise = () => {
    if (!isMyTurn) return;
    const allIn = raiseTo >= maxTotal;
    if (allIn) playAllIn(); else playRaise(raiseIntensity(raiseTo));
    onAct?.(canCheck ? 'bet' : 'raise', raiseTo);
    setDialerOpen(false);
  };
  const toggleDialer = () => { if (isMyTurn && canRaise) { playHover(); setDialerOpen((v) => !v); } };

  // ── Sound mute toggle (wired to the speaker icon). Lazy init reads the saved
  //    preference once on mount (client-only) — no effect, no cascading render. ─
  const [muted, setMutedState] = useState(() => isMuted());
  const onToggleMute = () => { const m = toggleMuted(); setMutedState(m); if (!m) playHover(); };

  // ── Powers (PRD §4.5) + voluntary Show Cards. Only shown when you're seated in
  //    the hand and the table has powers enabled. `forceShow` needs an opponent
  //    target, so it opens a small picker; the rest fire immediately. ──────────
  const powersEnabled = !!game?.config?.powers?.enabled;
  const allowedPowers = game?.config?.powers?.allowed || [];
  const seated = youSeat != null && !!heroP;
  const swapOpen = !!game?.swapWindow;
  const opponents = (game?.players || []).filter((p) => p.seat !== youSeat && !p.folded);
  const [powerPick, setPowerPick] = useState(null); // 'forceShow' | null
  const showPowers = seated && powersEnabled && allowedPowers.length > 0;

  // ── Sit out for N hands (1–5) ── keep your seat + stack while you step away;
  //    you're auto-skipped (no blinds, no clock) and return automatically after.
  const [sitPickerOpen, setSitPickerOpen] = useState(false);
  const canSitOut = youSeat != null && !!onSitOut;

  // Powers I've used this hand (grays them out) + transient feedback. Keyed by
  // handId so it resets each new hand. Peek's revealed card persists as a popup.
  const [usedPowers, setUsedPowers] = useState({});      // { [type]: true }
  const [powerToast, setPowerToast] = useState(null);    // { message } | null
  const [peekCard, setPeekCard] = useState(null);        // parsed card | null
  const ackSeenRef = useRef(0);
  const powersHandRef = useRef(handId);
  useEffect(() => {
    if (powersHandRef.current !== handId) {
      powersHandRef.current = handId;
      setUsedPowers({}); setPeekCard(null); setPowerToast(null);
    }
  }, [handId]);
  useEffect(() => {
    if (!powerAck || powerAck.at === ackSeenRef.current) return;
    ackSeenRef.current = powerAck.at;
    if (powerAck.power) setUsedPowers((u) => ({ ...u, [powerAck.power]: true }));
    if (powerAck.peekedCard) setPeekCard(parseCard(powerAck.peekedCard));
    if (powerAck.message) {
      setPowerToast({ message: powerAck.message });
      const id = setTimeout(() => setPowerToast(null), 3200);
      return () => clearTimeout(id);
    }
  }, [powerAck]);

  const triggerPower = (type) => {
    if (!seated || powerDisabled(type)) return;
    if (type === 'forceShow') { playHover(); setPowerPick((v) => (v === 'forceShow' ? null : 'forceShow')); return; }
    if (type === 'blindSwap') { playHover(); onUsePower?.('blindSwap', [0]); return; }
    playHover(); onUsePower?.(type, []);
  };
  // A power is disabled if: not seated, it's already been used this hand, or (for
  // blindSwap) the pre-act window has closed.
  const powerDisabled = (type) => !seated || usedPowers[type] || (type === 'blindSwap' && !swapOpen);

  // Show-cards is offered once the hand is decided (showdown) or you're the last
  // one standing — and now ALSO right after you fold, so you can flash a bluff.
  // Only hidden once your cards are already revealed.
  const heroRevealed = !!heroP?.revealed;
  const contestants = (game?.players || []).filter((p) => !p.folded).length;
  const canShow = seated && !heroRevealed && heroP?.hole?.length > 0
    && (isShowdown || contestants <= 1 || heroP?.folded);
  const doShowCards = () => { if (!canShow) return; playFlip(); onShowCards?.(); };

  return (
    <div
      className="rt-root"
      ref={stageRef}
      style={{
        '--root-a': th.rootA,
        '--root-b': th.rootB,
        '--felt-glow': th.feltGlow,
        '--felt-a': th.feltA,
        '--felt-b': th.feltB,
        '--felt-rim': th.rim,
        '--felt-shadow': th.shadow,
        '--glow-top': th.glowTop,
      }}
    >
      <style>{CSS}</style>

      {/* ══ FULL-SCREEN WIN CELEBRATION ══ rendered on the ROOT (real viewport,
          not the scaled canvas) so the confetti + light flood the WHOLE screen.
          A golden radial flash, rotating light rays across everything, and 70
          confetti pieces raining edge-to-edge. ── */}
      {isShowdown && primaryWinner && (
        <div className="rt-celebrate" key={`celebrate-${handId}`}>
          <div className="rt-celebrate__flash" />
          <div className="rt-celebrate__rays" />
          <div className="rt-celebrate__confetti">
            {Array.from({ length: 70 }).map((_, i) => (
              <span
                key={i}
                className="rt-cfp"
                style={{
                  left: `${(i * 61.8) % 100}%`,
                  background: ['#e6c877', '#9b7cff', '#3ddc97', '#ff8fb0', '#6ab0ff', '#ffd24a'][i % 6],
                  width: `${7 + (i % 3) * 4}px`,
                  height: `${12 + (i % 4) * 4}px`,
                  animationDelay: `${(i % 12) * 0.11}s`,
                  animationDuration: `${2.6 + (i % 6) * 0.4}s`,
                  '--drift': `${((i % 9) - 4) * 60}px`,
                  '--spin': `${540 + (i % 5) * 360}deg`,
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Full-area felt backdrop: extends the table's purple curve edge-to-edge so
          wide windows have no blank left/right gap. Sits behind the scaled canvas,
          and is anchored to the SAME top as the in-canvas felt (210px × scale) so
          the curve lines up exactly where the seats sit. */}
      <div
        className="rt-feltbg"
        style={{ top: `${210 * scale + fit.offY}px`, height: `${1180 * scale}px` }}
      />

      {/* ── Edge controls: anchored to the ROOT (real screen edges), NOT the scaled
          canvas, so they always hug the far left/right instead of floating inward
          on wide screens. ─────────────────────────────────────────────────────── */}
      {/* Left rail: settings · leave · stand-up */}
      <div className="rt-lefttools">
        <button className="rt-tool" onClick={() => { playHover(); onOpenSettings?.(); }} title="Table settings" aria-label="Table settings">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" /></svg>
        </button>
        <button className="rt-tool" onClick={() => { playHover(); onLeaveRoom?.(); }} title="Leave table" aria-label="Leave table">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
        </button>
        {seated && (
          <button className="rt-tool" onClick={() => { playHover(); onLeaveSeat?.(); }} title="Stand up (leave your seat, keep watching)" aria-label="Stand up from seat">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><line x1="17" y1="8" x2="22" y2="13" /><line x1="22" y1="8" x2="17" y2="13" /></svg>
          </button>
        )}
      </div>

      {/* Right rail: theme dots + mute, then the Sit-out control below them */}
      <div className="rt-rightrail">
        <div className="rt-themedots">
          {THEME_ORDER.map((name) => (
            <button
              key={name}
              type="button"
              className={`rt-themedot${theme === name ? ' rt-themedot--on' : ''}`}
              title={`${name[0].toUpperCase()}${name.slice(1)} theme`}
              aria-label={`${name} theme`}
              onClick={() => pickTheme(name)}
              style={{ background: TABLE_THEMES[name].dot, color: TABLE_THEMES[name].dot }}
            />
          ))}
          <button
            className={`rt-mutebtn ${muted ? 'rt-mutebtn--muted' : ''}`}
            onClick={onToggleMute}
            title={muted ? 'Unmute table sounds' : 'Mute table sounds'}
            aria-label={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><line x1="23" y1="9" x2="17" y2="15" /><line x1="17" y1="9" x2="23" y2="15" /></svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14" /></svg>
            )}
          </button>
        </div>

        {canSitOut && (
          <div className="rt-sitout">
            {sittingOut ? (
              <div className="rt-sitout__active">
                <span className="rt-sitout__badge">🛑 Sitting out{sitOutHandsLeft > 0 ? ` · ${sitOutHandsLeft} left` : ''}</span>
                <button className="rt-sitout__return" onClick={() => onSitIn?.()}>Return now</button>
              </div>
            ) : sitPickerOpen ? (
              <div className="rt-sitout__picker">
                <span className="rt-sitout__prompt">Sit out for</span>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} className="rt-sitout__num" onClick={() => { onSitOut?.(n); setSitPickerOpen(false); }} title={`Sit out ${n} hand${n > 1 ? 's' : ''}`}>{n}</button>
                ))}
                <button className="rt-sitout__cancel" onClick={() => setSitPickerOpen(false)}>✕</button>
              </div>
            ) : (
              <button className="rt-sitout__btn" onClick={() => setSitPickerOpen(true)} title="Step away for a few hands — keep your seat and chips">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" /></svg>
                Sit out
              </button>
            )}
          </div>
        )}
      </div>

      <div className="rt-canvas" style={{ transform: `translate(${fit.offX}px, ${fit.offY}px) scale(${scale})` }}>
        <div className="rt-table" ref={tableRef}>
          {/* felt curve + ambient glows */}
          <div className="rt-felt" />
          <div className="rt-glow-top" />

          {/* ── BUSTED → RE-BUY overlay ── shown when your stack hits 0 so you can
              buy back in for a fresh stack instead of being stuck watching. */}
          {isBusted && onRebuy && (
            <div className="rt-rebuy">
              <div className="rt-rebuy__card">
                <div className="rt-rebuy__icon">💸</div>
                <div className="rt-rebuy__title">You're out of chips</div>
                <div className="rt-rebuy__sub">Buy back in to keep playing this table.</div>
                <button className="rt-rebuy__btn" onClick={() => { playHover(); onRebuy(); }}>
                  Buy in — {fmt(rebuyAmount)} chips
                </button>
                {buyInsUsed > 0 && (
                  <div className="rt-rebuy__count">Buy-ins so far: <b>{buyInsUsed}</b></div>
                )}
              </div>
            </div>
          )}

          {/* ── TOPBAR ── */}
          <div className="rt-topbar">
            <div className="rt-brand">
              <span className="rt-brand__icon">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="#e6c877"><path d="M12 2C9 6 4 8.2 4 12.8A4.6 4.6 0 0 0 11 16.7V19H8v2.2h8V19h-3v-2.3a4.6 4.6 0 0 0 7-3.9C20 8.2 15 6 12 2z" /></svg>
              </span>
              Straight Flush
            </div>
            <div />
            <div />
          </div>

          {/* ── POT ── */}
          <div className="rt-pot">
            <div className="rt-pot__label">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><ellipse cx="12" cy="6" rx="8" ry="2.6" /><path d="M4 6v6c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6V6" /><path d="M4 12v6c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6v-6" /></svg>
              Pot
            </div>
            <div className="rt-pot__row">
              <ChipStacks amount={potTotal} />
              <div className="rt-pot__pill" key={potTotal}><div className="rt-pot__amt">{fmt(potShown)}</div></div>
            </div>
          </div>

          {/* ── POT → WINNER chips: at showdown a burst of chips flies from the
              pot to the winning seat. Each chip gets its target offset + a small
              stagger so they stream toward the winner. ── */}
          {isShowdown && primaryWinner && (
            <div className="rt-potfly" key={`fly-${handId}`}>
              {Array.from({ length: 14 }).map((_, k) => {
                const dx = primaryWinner.pos.x - POT_X;
                const dy = primaryWinner.pos.y - POT_Y;
                const jitterX = (k % 5 - 2) * 10;
                const jitterY = (Math.floor(k / 5) - 1) * 8;
                return (
                  <div
                    key={k}
                    className="rt-flychip"
                    style={{
                      '--dx': `${dx + jitterX}px`,
                      '--dy': `${dy + jitterY}px`,
                      animationDelay: `${300 + k * 45}ms`,
                    }}
                  />
                );
              })}
            </div>
          )}

          {/* ── WINNER overlay: rotating golden rays + trophy + shine-swept name
              + cards popping in + counting pot. ── */}
          {isShowdown && primaryWinner && (
            <div className="rt-winner" key={`win-${handId}`}>
              <div className="rt-winner__rays" />
              <div className="rt-winner__trophy">🏆</div>
              <div className="rt-winner__title">WINNER</div>
              <div className="rt-winner__name">{primaryWinner.isBot ? '🤖 ' : ''}{primaryWinner.name}</div>
              {!primaryWinner.byFold && primaryWinner.hole?.[0] && (
                <div className="rt-winner__cards">
                  {primaryWinner.hole.slice(0, 2).map((code, idx) => {
                    const c = parseCard(code);
                    if (!c) return <div key={idx} className="rt-wcard rt-wcard--back" />;
                    return (
                      <div key={idx} className="rt-wcard" style={{ '--rot': `${idx === 0 ? -7 : 7}deg`, animationDelay: `${0.35 + idx * 0.15}s` }}>
                        <div className="rt-wcard__tl" style={{ color: c.color }}>{c.rank}<span>{c.glyph}</span></div>
                        <div className="rt-wcard__br" style={{ color: c.color }}>{c.glyph}</div>
                      </div>
                    );
                  })}
                </div>
              )}
              {primaryWinner.hand && <div className="rt-winner__hand">{primaryWinner.hand}</div>}
              <div className="rt-winner__amt">+{fmt(primaryWinner.amount)}</div>
            </div>
          )}

          {/* ── DEALER DECK (little glass pill under the pot, matches mockup) ── */}
          <div className="rt-deck">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="rgba(255,255,255,.5)"><path d="M12 2C9 6 4 8.2 4 12.8A4.6 4.6 0 0 0 11 16.7V19H8v2.2h8V19h-3v-2.3a4.6 4.6 0 0 0 7-3.9C20 8.2 15 6 12 2z" /></svg>
          </div>

          {/* ── COMMUNITY CARDS (dealt one-by-one with a swirl) ── */}
          <div className="rt-board">
            {[0, 1, 2, 3, 4].map((i) => {
              const c = parseCard(board[i]);
              // A card only appears once the deal animation has "revealed" it.
              const shown = c && i < revealed;
              if (!shown) {
                return (
                  <div key={i} className="rt-card rt-card--empty">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="rgba(150,130,235,.18)"><circle cx="9" cy="12" r="6" /><circle cx="15" cy="12" r="6" /></svg>
                  </div>
                );
              }
              // The card enters straight (no tilt), sliding in from an offset that
              // depends on its slot — exactly like the mockup: card 1 from the right,
              // card 3 from straight above, turn/river from the left with a bounce.
              // A 3D flip (back → face) plays on the inner layer as it lands.
              const dealing = i === animIndex;
              const isTurnRiver = i >= 3;
              const flyClass = dealing ? `rt-fly rt-fly--${i + 1}` : '';
              const flipClass = dealing ? `rt-bflip rt-bflip--${i + 1}` : '';
              return (
                <div key={i} className="rt-card-slot">
                  {/* fly-in layer: straight slide from an offset (no rotation) */}
                  <div className={flyClass}>
                    {/* flip layer: back → face reveal, staggered per card */}
                    <div className={`rt-cardflip ${flipClass}`}>
                      {/* back (shown before the flip) */}
                      <div className="rt-card rt-card__back" />
                      {/* face (revealed by the flip) */}
                      <div className="rt-card rt-card__face">
                        <div className="rt-card__tl" style={{ color: c.color }}>{c.rank}<span>{c.glyph}</span></div>
                        <div className="rt-card__br" style={{ color: c.color }}>{c.glyph}</div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* ── SATELLITE SEATS (5 fixed positions, like the mockup) ── */}
          {satellites.map((seat, i) => {
            const a = SAT_ANCHORS[i] || SAT_ANCHORS[SAT_ANCHORS.length - 1];
            const anchor = { left: (a.leftPx / BASE_W) * 100, top: (a.topPx / BASE_H) * 100, size: a.size };
            const p = engineBySeat[seat.index];
            const isTurn = toActSeat === seat.index;
            const isButton = game?.button === seat.index;
            const pill = statusPill(p, isTurn);
            const win = winnersBySeat[seat.index];
            const grad = AVATAR_GRADIENTS[(seat.index + 1) % AVATAR_GRADIENTS.length];
            const rightSide = a.leftPx > BASE_W / 2;
            return (
              <Seat
                key={seat.index}
                seat={seat} p={p} anchor={anchor} grad={grad} pill={pill}
                isTurn={isTurn} isButton={isButton} rightSide={rightSide}
                win={win} timerText={isTurn ? timerText : null}
                ringOffset={isTurn ? ringOffset : null} ringLen={ringLen}
              />
            );
          })}

          {/* ── HERO: your cards, bank, hand read ── */}
          {hero && (
            <>
              <div className="rt-hero-cards" key={`hero-${handId}`}>
                {heroP?.hole?.length ? heroP.hole.slice(0, 2).map((code, idx) => {
                  const c = parseCard(code);
                  const isLeft = idx === 0;
                  if (!c) {
                    return <div key={idx} className={`rt-herocard ${isLeft ? 'rt-herocard--l' : 'rt-herocard--r'} rt-herocard--back`} />;
                  }
                  return (
                    <div key={idx} className={`rt-herocard ${isLeft ? 'rt-herocard--l' : 'rt-herocard--r'}`}>
                      <div className="rt-herocard__tl" style={{ color: c.color }}>{c.rank}<span>{c.glyph}</span></div>
                      {!isLeft && <div className="rt-herocard__br" style={{ color: c.color }}>{c.glyph}</div>}
                    </div>
                  );
                }) : (
                  <>
                    <div className="rt-herocard rt-herocard--l rt-herocard--back" />
                    <div className="rt-herocard rt-herocard--r rt-herocard--back" />
                  </>
                )}
              </div>

              {/* Your bank: coin badge + stack. On your turn its border becomes a
                  depleting countdown ring. */}
              <div className="rt-bank">
                <div className={`rt-bank__inner ${isMyTurn ? 'rt-bank__inner--turn' : ''}`}>
                  {isMyTurn && secsLeft != null && (
                    <svg className="rt-bank__timer" viewBox="0 0 180 81" preserveAspectRatio="none">
                      <rect x="1.5" y="1.5" width="177" height="78" rx="11" pathLength="100"
                        fill="none" stroke="#3ddc97" strokeWidth="3" strokeLinecap="round"
                        strokeDasharray="100"
                        strokeDashoffset={100 - (100 * secsLeft / (turnSeconds || 30))}
                        style={{ transition: 'stroke-dashoffset .25s linear', filter: 'drop-shadow(0 0 4px #3ddc97)' }}
                      />
                    </svg>
                  )}
                  <div className="rt-bank__label">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 8h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Z" /><path d="M4 8V6a2 2 0 0 1 2-2h9l5 4" /><circle cx="16" cy="14" r="1.4" fill="currentColor" /></svg>
                    Your Bank
                    {buyInsUsed > 0 && (
                      <span className="rt-bank__buyins" title={`You've taken ${buyInsUsed} buy-in${buyInsUsed > 1 ? 's' : ''}`}>
                        · {buyInsUsed} buy-in{buyInsUsed > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                  <div className="rt-bank__row">
                    {/* Just the live table stack — it goes down as you bet and up
                        when you win. (The old frozen account-wallet badge was
                        removed: a static number beside the moving stack read as a
                        bug.) */}
                    <div className="rt-bank__amt">{fmt(heroP ? heroP.stack : hero.stack)}</div>
                  </div>
                </div>
              </div>

              {/* Your live hand read: win-equity % + made-hand label. */}
              {heroP && !heroP.folded && (heroP.handLabel || heroP.equity != null) && (
                <div className="rt-handread">
                  {heroP.equity != null && <div className="rt-handread__pct">{heroP.equity}%</div>}
                  {heroP.handLabel && <div className="rt-handread__label">{heroP.handLabel}</div>}
                </div>
              )}
            </>
          )}

          {/* ── PEEK POPUP: the upcoming community card revealed by Peek ── */}
          {peekCard && (
            <div className="rt-peek" onClick={() => setPeekCard(null)} title="Dismiss">
              <div className="rt-peek__label">👁️ Next community card</div>
              <div className="rt-peek__card" style={{ color: peekCard.color }}>
                <span className="rt-peek__rank">{peekCard.rank}</span>
                <span className="rt-peek__suit">{peekCard.glyph}</span>
              </div>
              <div className="rt-peek__hint">tap to dismiss</div>
            </div>
          )}

          {/* ── POWER TOAST: confirmation for God Hand / Time Steal / Blind Swap ── */}
          {powerToast && (
            <div className="rt-powertoast">⚡ {powerToast.message}</div>
          )}

          {/* ── POWERS + SHOW CARDS (floating, bottom-left above the self-cam) ── */}
          {(showPowers || canShow) && (
            <div className="rt-powers">
              {showPowers && (
                <>
                  <div className="rt-powers__title">⚡ Powers</div>
                  <div className="rt-powers__row">
                    {allowedPowers.map((type) => {
                      const meta = POWER_META[type];
                      if (!meta) return null;
                      const used = !!usedPowers[type];
                      const dis = powerDisabled(type);
                      return (
                        <button
                          key={type}
                          className={`rt-power ${dis ? 'rt-power--off' : ''} ${used ? 'rt-power--used' : ''} ${powerPick === type ? 'rt-power--active' : ''}`}
                          title={used ? `${meta.label} — used this hand` : meta.desc}
                          disabled={dis}
                          onMouseEnter={() => !dis && playHover()}
                          onClick={() => triggerPower(type)}
                        >
                          <span className="rt-power__icon">{meta.icon}</span>
                          <span className="rt-power__label">{meta.label}</span>
                          {used && <span className="rt-power__used">✓ used</span>}
                          {!used && type === 'blindSwap' && <span className="rt-power__hint">{swapOpen ? 'open' : 'closed'}</span>}
                          {!used && meta.vision && <span className="rt-power__vis">vision</span>}
                        </button>
                      );
                    })}
                  </div>
                  {powerPick === 'forceShow' && (
                    <div className="rt-power-pick">
                      <span className="rt-power-pick__q">Force who to show?</span>
                      <div className="rt-power-pick__opts">
                        {opponents.length === 0 && <span className="rt-power-pick__none">No opponents</span>}
                        {opponents.map((o) => {
                          const occ = seats.find((s) => s.index === o.seat)?.occupant;
                          return (
                            <button key={o.seat} className="rt-power-pick__btn" onClick={() => { playHover(); onUsePower?.('forceShow', [o.seat]); setPowerPick(null); }}>
                              {occ?.name || `Seat ${o.seat}`}
                            </button>
                          );
                        })}
                        <button className="rt-power-pick__btn rt-power-pick__btn--cancel" onClick={() => setPowerPick(null)}>Cancel</button>
                      </div>
                    </div>
                  )}
                </>
              )}
              {canShow && (
                <button className="rt-showcards" onMouseEnter={playHover} onClick={doShowCards}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>
                  Show cards
                </button>
              )}
            </div>
          )}

          {/* ── SELF CAM (your own live video + camera/mic toggles) ── */}
          <div className="rt-selfcam">
            {hero?.occupant?.userId
              ? <SeatVideo userId={hero.occupant.userId} className="rt-selfcam__video" />
              : null}

            {/* Placeholder + status: when the camera is off it doubles as a big,
                obvious "enable camera" target so the small buttons are never the
                only way in. Reflects connecting / off / on states clearly. */}
            {!localAV ? (
              <div className="rt-selfcam__ph rt-selfcam__ph--muted">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M15 10l6-3v10l-6-3M2 6h11v12H2zM2 2l20 20" /><line x1="2" y1="2" x2="22" y2="22" /></svg>
                <span>Camera unavailable</span>
                <small>Video is off for this table</small>
              </div>
            ) : !localAV.camOn ? (
              <button
                className="rt-selfcam__enable"
                onClick={() => { playHover(); localAV.toggleCam(); }}
                disabled={localAV.busy}
                title={localAV.connected ? 'Turn your camera on' : 'Connecting to video…'}
              >
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M15 10l6-3v10l-6-3v-4Z" /><rect x="2" y="6" width="13" height="12" rx="2" /></svg>
                <span>{localAV.busy ? 'Starting…' : !localAV.connected ? 'Connecting…' : 'Turn on camera'}</span>
                <small>Tap to let the table see you</small>
              </button>
            ) : null}

            <div className="rt-selfcam__tag"><span className="rt-dot" /> You</div>

            {/* AV permission / device error (shown until the next successful toggle). */}
            {localAV?.error && (
              <div className="rt-averr" role="alert" onClick={localAV.clearError} title="Dismiss">
                {localAV.error.message}
              </div>
            )}

            {/* Live toggle feedback — every mic/cam click shows its outcome here
                ("Mic on…", "Mic on ✓", or exactly why it failed). */}
            {localAV?.status && <div className="rt-avstatus">{localAV.status}</div>}

            {/* Mic + camera toggles — shown once the camera is on. Round icon
                buttons: green when live, red when off. */}
            {localAV && localAV.camOn && (
              <div className="rt-camctrls">
                <button
                  className={`rt-cambtn ${localAV.micOn ? 'rt-cambtn--on' : 'rt-cambtn--off'}`}
                  onClick={() => { localAV.toggleMic(); try { playHover(); } catch {} }}
                  title={localAV.micOn ? 'Turn microphone off' : 'Turn microphone on'}
                  aria-label={localAV.micOn ? 'Mute mic' : 'Unmute mic'}
                >
                  {localAV.micOn ? (
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
                  ) : (
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M9 9v-3a3 3 0 0 1 6 0v3m0 4a3 3 0 0 1-5 2.2M5 11a7 7 0 0 0 10.6 6M12 18v3" /><line x1="3" y1="3" x2="21" y2="21" /></svg>
                  )}
                </button>
                <button
                  className="rt-cambtn rt-cambtn--on"
                  onClick={() => { localAV.toggleCam(); try { playHover(); } catch {} }}
                  title="Turn camera off"
                  aria-label="Turn camera off"
                >
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M15 10l6-3v10l-6-3v-4Z" /><rect x="2" y="6" width="13" height="12" rx="2" /></svg>
                </button>
              </div>
            )}

          </div>

          {/* ── RAISE DIALER (slider + quick sizes), shown on your turn ── */}
          {isMyTurn && canRaise && dialerOpen && (
            <div className="rt-dialer">
              <div className="rt-dialer__head">
                <span className="rt-dialer__label">{canCheck ? 'Bet' : 'Raise to'}</span>
                <span className="rt-dialer__amt">{fmt(raiseTo)}{raiseTo >= maxTotal ? ' · All-in' : ''}</span>
              </div>
              <input
                className="rt-dialer__range"
                type="range"
                min={minRaiseTotal}
                max={maxTotal}
                step={10}
                value={raiseTo}
                onMouseEnter={playHover}
                onChange={(e) => { setRawRaise(+e.target.value); playHover(); }}
                style={{
                  background: `linear-gradient(90deg,#3ddc97 ${
                    maxTotal > minRaiseTotal ? ((raiseTo - minRaiseTotal) / (maxTotal - minRaiseTotal)) * 100 : 0
                  }%,#2a2b40 0%)`,
                }}
              />
              <div className="rt-dialer__marks">
                <span>{fmt(minRaiseTotal)}</span>
                <span>{fmt(maxTotal)}</span>
              </div>
              <div className="rt-dialer__quick">
                <button onMouseEnter={playHover} onClick={() => { playHover(); potFrac(0.5); }}>½ Pot</button>
                <button onMouseEnter={playHover} onClick={() => { playHover(); potFrac(0.75); }}>¾ Pot</button>
                <button onMouseEnter={playHover} onClick={() => { playHover(); potFrac(1); }}>Pot</button>
                <button onMouseEnter={playHover} onClick={() => { playHover(); setRawRaise(maxTotal); }}>All-in</button>
              </div>
              <button
                className="rt-dialer__confirm"
                onMouseEnter={playHover}
                onClick={doConfirmRaise}
              >
                {canCheck ? 'Bet' : 'Raise to'} {fmt(raiseTo)}
              </button>
            </div>
          )}

          {/* ── BOTTOM ACTION BAR (live, hero only) ── */}
          <div className="rt-bottombar">
            <div />
            <div className={`rt-actions ${isMyTurn ? '' : 'rt-actions--off'}`}>
              <div className="rt-act rt-act--fold" onMouseEnter={() => isMyTurn && playHover()} onClick={doFold}>
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="5" width="12" height="15" rx="2" /><path d="M8 3h10a2 2 0 0 1 2 2v12" /></svg>
                Fold<sup>F</sup>
              </div>
              <div
                className={`rt-act rt-act--raise ${canRaise ? '' : 'rt-act--disabled'}`}
                onMouseEnter={() => isMyTurn && canRaise && playHover()}
                onClick={toggleDialer}
              >
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 19V6M5 12l7-7 7 7" /><path d="M5 19h14" opacity=".5" /></svg>
                {canCheck ? 'Bet' : 'Raise'}<sup>R</sup>
              </div>
              <div className="rt-act rt-act--check" onMouseEnter={() => isMyTurn && playHover()} onClick={doCheckOrCall}>
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 8h13l-3-3M20 16H7l3 3" /></svg>
                {canCheck ? 'Check' : `Call ${fmt(toCall)}`}<sup>C</sup>
              </div>
            </div>
            <div />
          </div>
        </div>
      </div>
    </div>
  );
}

// ── One satellite seat (avatar ring, status pill, name/stack, folded cards,
//    dealer chip, live turn ring + countdown). ──────────────────────────────
function Seat({ seat, p, anchor, grad, pill, isTurn, isButton, rightSide, win, timerText, ringOffset, ringLen }) {
  const size = anchor.size;
  const name = seat.occupant?.name || 'Player';
  const initials = seat.occupant?.isBot ? '🤖' : name.slice(0, 2).toUpperCase();
  const stack = p ? p.stack : seat.stack;
  const bet = p?.bet || 0;
  const folded = p?.folded;
  const turnColor = '#3ddc97';

  return (
    <div className="rt-seat" style={{ left: `${anchor.left}%`, top: `${anchor.top}%` }}>
      {pill && (
        <div className="rt-pill" style={{ color: pill.color, background: pill.bg, border: `1px solid ${pill.bd}` }}>{pill.text}</div>
      )}
      <div className="rt-avatarwrap" style={{ width: size, height: size, opacity: folded ? 0.4 : 1, transform: folded ? 'scale(.9)' : 'scale(1)', filter: folded ? 'grayscale(.6)' : 'none' }}>
        <div
          className="rt-avatar"
          style={{
            width: size, height: size, background: grad,
            boxShadow: isTurn
              ? `0 18px 36px rgba(0,0,0,.4),0 0 0 3px ${turnColor}8c,0 0 34px ${turnColor}4d`
              : '0 18px 36px rgba(0,0,0,.4)',
          }}
        >
          {/* Live LiveKit video for this player, if publishing; else avatar/initials. */}
          <SeatVideo userId={seat.occupant?.userId} className="rt-avatar__video" />
          <div className="rt-avatar__fallback">
            {seat.occupant?.avatar
              ? <img src={seat.occupant.avatar} alt="" className="rt-avatar__img" />
              : <span className="rt-avatar__ini">{initials}</span>}
          </div>
        </div>

        {/* live turn ring + countdown */}
        {isTurn && ringOffset != null && (
          <>
            <svg width={size + 18} height={size + 18} viewBox={`0 0 ${size + 18} ${size + 18}`} className="rt-ring">
              <circle cx={(size + 18) / 2} cy={(size + 18) / 2} r="84" fill="none" stroke="rgba(255,255,255,.10)" strokeWidth="5" transform={`scale(${(size + 18) / 178})`} style={{ transformOrigin: 'center' }} />
              <circle cx={(size + 18) / 2} cy={(size + 18) / 2} r="84" fill="none" stroke={turnColor} strokeWidth="5" strokeLinecap="round" strokeDasharray={ringLen} strokeDashoffset={ringOffset} transform={`scale(${(size + 18) / 178})`} style={{ transformOrigin: 'center', filter: `drop-shadow(0 0 6px ${turnColor})`, transition: 'stroke-dashoffset .25s linear' }} />
            </svg>
            {timerText && <div className="rt-timer" style={{ color: turnColor, borderColor: `${turnColor}99` }}>{timerText}</div>}
          </>
        )}

        {/* Hole cards: face-DOWN by default, but when this player chose to reveal
            (Show Cards / showdown) they FLIP FACE-UP so everyone sees them, with a
            staggered flip animation. */}
        {p?.revealed && p.hole?.some(Boolean) ? (
          <div className={`rt-seatcards rt-seatcards--reveal ${rightSide ? 'rt-seatcards--l' : 'rt-seatcards--r'}`} key={`rev-${seat.index}`}>
            {p.hole.slice(0, 2).map((code, i) => {
              const c = parseCard(code);
              return (
                <div key={i} className={`rt-seatcard rt-seatcard--face rt-seatcard--flip${i === 0 ? ' rt-seatcard--behind' : ''}`} style={{ animationDelay: `${i * 0.12}s` }}>
                  {c && <span className="rt-seatcard__rank" style={{ color: c.color }}>{c.rank}<b>{c.glyph}</b></span>}
                </div>
              );
            })}
          </div>
        ) : (
          <div className={`rt-seatcards ${rightSide ? 'rt-seatcards--l' : 'rt-seatcards--r'}`}>
            <div className="rt-seatcard rt-seatcard--behind" />
            <div className="rt-seatcard">
              <span className="rt-seatcard__pips">
                <span className="rt-pip rt-pip--a" /><span className="rt-pip rt-pip--b" />
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="rt-seatmeta">
        <div className="rt-seatname">
          {name}
          {isButton && <span className="rt-dchip">D</span>}
          {seat.buyInsUsed > 0 && (
            <span className="rt-buyinbadge" title={`${seat.buyInsUsed} buy-in${seat.buyInsUsed > 1 ? 's' : ''}`}>
              {seat.buyInsUsed} buy-in{seat.buyInsUsed > 1 ? 's' : ''}
            </span>
          )}
        </div>
        <div className="rt-seatstats">
          <div className="rt-chipcount">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8a8ca6" strokeWidth="1.8"><ellipse cx="12" cy="6" rx="8" ry="2.6" /><path d="M4 6v6c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6V6" /><path d="M4 12v6c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6v-6" /></svg>
            {fmt(stack)}
          </div>
          {bet > 0 && (
            <div className="rt-betcount">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="#8a8ca6"><circle cx="9" cy="12" r="6" opacity=".55" /><circle cx="15" cy="12" r="6" /></svg>
              {fmt(bet)}
            </div>
          )}
        </div>
        {win > 0 && <div className="rt-win">+{fmt(win)}</div>}
      </div>
    </div>
  );
}

// ── Poker chip stacks whose height scales with the pot (ported from the mockup's
//    buildChips, made deterministic — no Math.random). ───────────────────────
function ChipStacks({ amount }) {
  const tops = ['#e8922e', '#2c2c34', '#7b5cff', '#f5c542', '#e5484d', '#3a7bd5'];
  let nStacks;
  if (amount < 1500) nStacks = 2;
  else if (amount < 5000) nStacks = 3;
  else if (amount < 12000) nStacks = 4;
  else if (amount < 30000) nStacks = 5;
  else nStacks = 6;
  if (amount <= 0) nStacks = 1;
  const tall = Math.max(6, Math.min(30, Math.round(amount / 650)));
  const tallIndex = Math.min(nStacks - 1, Math.floor(nStacks / 2));
  const heights = [];
  for (let i = 0; i < nStacks; i++) heights.push(i === tallIndex ? tall : 3 + ((i * 2) % 5));
  const step = 4.2, discH = 12, discW = 36;

  return (
    <div className="rt-chips">
      {heights.map((h, si) => (
        <div key={si} className="rt-stack" style={{ width: discW, height: (h - 1) * step + discH, marginLeft: si === 0 ? 0 : -16 }}>
          {Array.from({ length: h }).map((_, i) => {
            const isCap = i === h - 1;
            return (
              <div
                key={i}
                className="rt-disc"
                style={{
                  bottom: i * step, width: discW, height: discH,
                  background: isCap ? tops[si % tops.length] : 'linear-gradient(90deg,#a6a6b3 0%,#f7f7fb 28%,#ffffff 52%,#c4c4d0 100%)',
                  boxShadow: isCap ? 'inset 0 0 0 3px rgba(255,255,255,.4), 0 1px 2px rgba(0,0,0,.4)' : '0 1px 0 rgba(0,0,0,.14)',
                  border: isCap ? '1px solid rgba(0,0,0,.18)' : 'none',
                }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ── Self-contained styles (namespaced rt-*), faithful to the mockup. ─────────
const CSS = `
/* The root fills the whole table area. Beyond the scaled canvas, instead of flat
   black we bleed the same themed felt glow outward so the left/right/top blend
   seamlessly into the table — no dead gap on wide screens. */
.rt-root{position:absolute;inset:0;overflow:hidden;font-family:'Poppins',system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;transition:background .35s ease;
  background:
    radial-gradient(ellipse 70% 60% at 50% 34%, var(--felt-glow,rgba(120,92,210,.30)), transparent 70%),
    linear-gradient(180deg,var(--root-a,#0f1020) 0%,var(--root-b,#0b0c16) 100%);}
/* Full-width felt backdrop — a big elliptical curve spanning the whole area so
   the purple felt reaches both edges on wide screens (no blank side bands). It
   mirrors .rt-felt's look but is sized to the root, not the 1300px canvas. */
.rt-feltbg{position:absolute;left:50%;transform:translateX(-50%);width:150%;min-width:1560px;border-radius:50%;pointer-events:none;z-index:0;
  background:radial-gradient(ellipse 58% 44% at 50% 8%, var(--felt-glow,rgba(120,92,210,.30)), rgba(20,18,40,0) 62%), linear-gradient(180deg,var(--felt-a,#181a2e),var(--felt-b,#101122));
  border-top:1px solid var(--felt-rim,rgba(160,140,240,.16));
  box-shadow:inset 0 60px 130px -50px var(--felt-shadow,rgba(130,100,215,.35));
  transition:background .35s ease, box-shadow .35s ease;}
.rt-canvas{position:absolute;top:0;left:0;width:${BASE_W}px;height:${BASE_H}px;transform-origin:top left;z-index:1;}
/* Transparent so the full-width .rt-feltbg shows through continuously (no seam at
   the canvas edge). overflow:visible lets seats/cards near the edge not clip. */
.rt-table{position:relative;width:${BASE_W}px;height:${BASE_H}px;overflow:visible;background:transparent;color:#fff;transition:background .35s ease;}
/* Whole-table "earthquake" when the turn/river slams down (mockup: tableShake). */
.rt-table--shake{animation:rt-tableshake .5s cubic-bezier(.36,.07,.19,.97) both;}
@keyframes rt-tableshake{
  0%  {transform:translate(0,0) rotate(0deg);}
  12% {transform:translate(-16px,10px) rotate(-.8deg);}
  24% {transform:translate(14px,-8px) rotate(.8deg);}
  38% {transform:translate(-11px,7px) rotate(-.55deg);}
  52% {transform:translate(8px,-5px) rotate(.4deg);}
  66% {transform:translate(-5px,3px) rotate(-.25deg);}
  80% {transform:translate(3px,-2px) rotate(.15deg);}
  100%{transform:translate(0,0) rotate(0deg);}
}
/* The felt curve now lives on .rt-feltbg (full-width), so the in-canvas felt is
   hidden to avoid a doubled ellipse / seam. Kept in the DOM for layout stability. */
.rt-felt{display:none;}
.rt-glow-top{position:absolute;top:-140px;left:50%;transform:translateX(-50%);width:900px;height:600px;background:radial-gradient(ellipse at center, var(--glow-top,rgba(138,110,225,.28)), transparent 60%);pointer-events:none;transition:background .35s ease;}
/* in-game felt theme toggle (red / green / purple) — lives in the right rail */
.rt-themedots{display:flex;gap:9px;align-items:center;}
.rt-themedot{width:16px;height:16px;border-radius:50%;border:none;padding:0;cursor:pointer;box-shadow:0 0 0 1px rgba(255,255,255,.22);transition:transform .12s ease, box-shadow .12s ease;}
.rt-themedot:hover{transform:scale(1.14);}
.rt-themedot--on{box-shadow:0 0 0 2px #0b0c16,0 0 0 4px currentColor;}
/* Right rail — anchored to the ROOT's real right edge (not the scaled canvas),
   stacking the theme dots + mute, then the sit-out control below. */
.rt-rightrail{position:absolute;top:24px;right:26px;z-index:12;display:flex;flex-direction:column;align-items:flex-end;gap:14px;}
.rt-mutebtn{display:grid;place-items:center;width:34px;height:34px;padding:0;border-radius:50%;cursor:pointer;color:#8b8fae;
  background:rgba(24,20,38,.5);border:1px solid rgba(160,140,240,.14);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
  transition:color .15s ease,background .15s ease;margin-left:4px;}
.rt-mutebtn:hover{color:#fff;background:rgba(40,34,64,.8);}
.rt-mutebtn--muted{color:#ff6a72;}
/* Sit-out control */
.rt-sitout{display:flex;justify-content:flex-end;font-family:inherit;}
.rt-sitout__btn{display:flex;align-items:center;gap:7px;padding:8px 14px;border-radius:999px;background:rgba(24,20,38,.72);border:1px solid rgba(160,140,240,.32);color:#c9cbe0;font-size:13px;font-weight:600;cursor:pointer;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);transition:background .15s ease,border-color .15s ease,color .15s ease;}
.rt-sitout__btn:hover{background:rgba(40,34,64,.85);border-color:rgba(180,160,255,.55);color:#fff;}
.rt-sitout__picker{display:flex;align-items:center;gap:6px;padding:7px 10px;border-radius:999px;background:rgba(24,20,38,.9);border:1px solid rgba(160,140,240,.4);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}
.rt-sitout__prompt{font-size:12px;color:#a9a6c4;margin-right:2px;font-weight:500;}
.rt-sitout__num{width:28px;height:28px;border-radius:50%;border:1px solid rgba(160,140,240,.4);background:rgba(58,48,92,.5);color:#eae6ff;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;transition:background .12s ease,transform .12s ease;}
.rt-sitout__num:hover{background:rgba(120,92,210,.9);transform:scale(1.1);}
.rt-sitout__cancel{width:26px;height:26px;border-radius:50%;border:none;background:transparent;color:#8b88a6;font-size:14px;cursor:pointer;}
.rt-sitout__cancel:hover{color:#fff;}
.rt-sitout__active{display:flex;align-items:center;gap:9px;padding:7px 12px;border-radius:999px;background:rgba(40,20,26,.82);border:1px solid rgba(255,106,114,.4);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}
.rt-sitout__badge{font-size:13px;font-weight:600;color:#ffb0b4;}
.rt-sitout__return{padding:5px 12px;border-radius:999px;border:1px solid rgba(61,220,151,.55);background:rgba(18,35,24,.8);color:#3ddc97;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;transition:background .12s ease;}
.rt-sitout__return:hover{background:rgba(61,220,151,.2);}
.rt-topbar{position:absolute;top:0;left:0;right:0;height:74px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:0 34px;z-index:7;}
.rt-brand{display:flex;align-items:center;gap:11px;font-size:20px;font-weight:700;letter-spacing:-.4px;}
.rt-brand__icon{display:grid;place-items:center;width:32px;height:32px;border-radius:9px;background:linear-gradient(145deg,#2a2b40,#14141f);border:1px solid rgba(214,178,94,.55);box-shadow:0 4px 12px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.06);}
/* Left rail — anchored to the ROOT's real left edge, vertically centered-ish. */
.rt-lefttools{position:absolute;top:96px;left:26px;display:flex;flex-direction:column;gap:14px;z-index:12;}
.rt-tool{display:grid;place-items:center;width:40px;height:40px;padding:0;border-radius:11px;cursor:pointer;color:#8b8fae;
  background:rgba(24,20,38,.5);border:1px solid rgba(160,140,240,.14);
  backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);transition:color .15s ease,background .15s ease,border-color .15s ease,transform .1s ease;}
.rt-tool:hover{color:#fff;background:rgba(40,34,64,.75);border-color:rgba(180,160,255,.4);transform:translateY(-1px);}
.rt-tool:active{transform:translateY(0);}
.rt-pot{position:absolute;top:388px;left:50%;transform:translateX(-50%);z-index:8;display:flex;flex-direction:column;align-items:center;gap:8px;}
.rt-pot__label{display:flex;align-items:center;gap:8px;font-size:19px;color:#fff;letter-spacing:.6px;}
.rt-pot__row{display:flex;align-items:flex-end;gap:18px;}
.rt-pot__pill{display:flex;align-items:center;justify-content:center;padding:8px 28px;border:2px solid rgba(255,255,255,.5);border-radius:999px;background:rgba(255,255,255,.08);
  /* quick scale-punch + gold glow each time the pot changes (keyed re-mount) */
  animation:rt-pot-punch .4s cubic-bezier(.2,.9,.3,1.3) both;}
@keyframes rt-pot-punch{0%{transform:scale(1);}35%{transform:scale(1.12);box-shadow:0 0 22px rgba(230,200,119,.5);border-color:rgba(230,200,119,.9);}100%{transform:scale(1);}}
.rt-pot__amt{font-size:32px;font-weight:600;letter-spacing:-1px;line-height:1;color:#e6c877;}
/* dealer deck pill under the pot (decorative, matches the mockup) */
.rt-deck{position:absolute;top:492px;left:50%;transform:translateX(-50%);z-index:6;display:grid;place-items:center;width:38px;height:24px;border-radius:999px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.18);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);box-shadow:inset 0 1px 0 rgba(255,255,255,.12);}
/* ── Pot → winner flying chips ── */
.rt-potfly{position:absolute;top:430px;left:650px;width:0;height:0;z-index:9;pointer-events:none;}
.rt-flychip{position:absolute;left:-18px;top:-6px;width:36px;height:12px;border-radius:50%;
  background:linear-gradient(90deg,#a6a6b3 0%,#f7f7fb 28%,#ffffff 52%,#c4c4d0 100%);
  box-shadow:0 2px 4px rgba(0,0,0,.5);opacity:0;
  animation:rt-fly .62s cubic-bezier(.4,.1,.5,1) both;}
@keyframes rt-fly{
  0%  {opacity:0;transform:translate(0,0) scale(1.1);}
  12% {opacity:1;}
  100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.5);}
}
/* ── Winner overlay (transparent, centre table) ── */
/* ══ FULL-SCREEN WIN CELEBRATION (on .rt-root, covers the whole viewport) ══════
   A golden flash blooms across everything, light rays sweep the entire screen,
   and confetti rains edge-to-edge. pointer-events:none so play isn't blocked. */
.rt-celebrate{position:absolute;inset:0;z-index:40;pointer-events:none;overflow:hidden;}
/* one-shot golden bloom over the whole screen */
.rt-celebrate__flash{position:absolute;inset:0;
  background:radial-gradient(ellipse 80% 70% at 50% 42%, rgba(230,200,119,.42), rgba(230,200,119,.12) 45%, transparent 70%);
  opacity:0;animation:rt-flash 2.6s ease-out both;}
@keyframes rt-flash{0%{opacity:0;}12%{opacity:1;}55%{opacity:.5;}100%{opacity:0;}}
/* huge rotating light rays spanning the full viewport */
.rt-celebrate__rays{position:absolute;left:50%;top:44%;width:220vmax;height:220vmax;
  transform:translate(-50%,-50%);
  background:repeating-conic-gradient(from 0deg, rgba(230,200,119,.10) 0deg 6deg, transparent 6deg 20deg);
  -webkit-mask-image:radial-gradient(circle, #000 0%, transparent 60%);
  mask-image:radial-gradient(circle, #000 0%, transparent 60%);
  opacity:0;animation:rt-rays-spin 14s linear infinite, rt-rays-fade 3s ease-out both;}
@keyframes rt-rays-spin{0%{transform:translate(-50%,-50%) rotate(0deg);}100%{transform:translate(-50%,-50%) rotate(360deg);}}
@keyframes rt-rays-fade{0%{opacity:0;}15%{opacity:1;}70%{opacity:.7;}100%{opacity:0;}}
/* confetti raining across the entire screen */
.rt-celebrate__confetti{position:absolute;inset:0;}
.rt-cfp{position:absolute;top:-30px;border-radius:2px;opacity:0;
  box-shadow:0 0 6px rgba(0,0,0,.2);
  animation-name:rt-cfp-fall;animation-timing-function:cubic-bezier(.25,.45,.55,1);animation-fill-mode:forwards;}
@keyframes rt-cfp-fall{
  0%  {opacity:0;transform:translate(0,0) rotate(0deg);}
  5%  {opacity:1;}
  85% {opacity:1;}
  100%{opacity:0;transform:translate(var(--drift,0px),105vh) rotate(var(--spin,540deg));}
}
/* ── WINNER banner (inside the canvas) ── */
.rt-winner{position:absolute;top:270px;left:50%;z-index:13;
  display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;
  padding:26px 44px;border-radius:26px;
  background:radial-gradient(ellipse at 50% 20%,rgba(230,200,119,.26),rgba(10,10,20,.78) 74%);
  border:1.5px solid rgba(230,200,119,.45);
  backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);
  transform:translateX(-50%);transform-origin:center top;overflow:hidden;
  animation:rt-winpop .6s cubic-bezier(.16,1.1,.3,1.2) both, rt-winglow 2.2s ease-in-out .6s infinite;}
@keyframes rt-winpop{
  0%  {opacity:0;transform:translateX(-50%) translateY(26px) scale(.6);}
  55% {opacity:1;transform:translateX(-50%) translateY(-6px) scale(1.07);}
  75% {transform:translateX(-50%) translateY(2px) scale(.98);}
  100%{opacity:1;transform:translateX(-50%) translateY(0) scale(1);}
}
@keyframes rt-winglow{
  0%,100%{box-shadow:0 0 55px rgba(230,200,119,.25), inset 0 0 34px rgba(230,200,119,.06);}
  50%    {box-shadow:0 0 100px rgba(230,200,119,.55), inset 0 0 48px rgba(230,200,119,.16);}
}
/* slowly-rotating golden light rays behind the banner content */
.rt-winner__rays{position:absolute;left:50%;top:50%;width:560px;height:560px;pointer-events:none;z-index:0;
  background:repeating-conic-gradient(from 0deg, rgba(230,200,119,.14) 0deg 9deg, transparent 9deg 24deg);
  border-radius:50%;
  -webkit-mask-image:radial-gradient(circle, #000 0%, transparent 68%);
  mask-image:radial-gradient(circle, #000 0%, transparent 68%);
  animation:rt-rays 9s linear infinite;}
@keyframes rt-rays{0%{transform:translate(-50%,-50%) rotate(0deg);}100%{transform:translate(-50%,-50%) rotate(360deg);}}
.rt-winner>*:not(.rt-winner__rays){position:relative;z-index:1;}
.rt-winner__trophy{font-size:40px;line-height:1;filter:drop-shadow(0 4px 14px rgba(230,200,119,.55));
  animation:rt-trophy-in .7s cubic-bezier(.16,1.2,.3,1.35) .15s both, rt-trophybob 1.6s ease-in-out .9s infinite;}
@keyframes rt-trophy-in{0%{opacity:0;transform:scale(0) rotate(-30deg);}70%{opacity:1;transform:scale(1.2) rotate(8deg);}100%{opacity:1;transform:scale(1) rotate(0deg);}}
@keyframes rt-trophybob{0%,100%{transform:translateY(0) rotate(-3deg);}50%{transform:translateY(-5px) rotate(3deg);}}
.rt-winner__title{font-size:15px;font-weight:800;letter-spacing:.42em;text-indent:.42em;color:#e6c877;
  text-shadow:0 2px 12px rgba(230,200,119,.5);animation:rt-fade-up .5s ease .25s both;}
/* winner name: gold gradient text with a moving shine sweep */
.rt-winner__name{font-size:30px;font-weight:800;letter-spacing:-.3px;
  background:linear-gradient(100deg,#fff 20%,#e6c877 38%,#fff8e0 50%,#e6c877 62%,#fff 80%);
  background-size:220% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;
  animation:rt-fade-up .5s ease .32s both, rt-shine 2.4s linear .8s infinite;}
@keyframes rt-shine{0%{background-position:120% 0;}100%{background-position:-120% 0;}}
@keyframes rt-fade-up{0%{opacity:0;transform:translateY(10px);}100%{opacity:1;transform:translateY(0);}}
.rt-winner__cards{display:flex;gap:10px;margin:6px 0 2px;}
.rt-wcard{width:74px;height:104px;background:rgba(255,255,255,.94);border-radius:11px;padding:9px 11px;position:relative;
  box-shadow:0 16px 30px rgba(0,0,0,.5),0 0 24px rgba(230,200,119,.25);
  transform:rotate(var(--rot,0deg));
  animation:rt-wcard-in .5s cubic-bezier(.16,1.15,.3,1.3) both;}
@keyframes rt-wcard-in{0%{opacity:0;transform:translateY(24px) rotate(var(--rot,0deg)) scale(.5);}100%{opacity:1;transform:translateY(0) rotate(var(--rot,0deg)) scale(1);}}
.rt-wcard--back{background:linear-gradient(150deg,#8b6bff,#4a2fb0);border:1px solid rgba(255,255,255,.28);}
.rt-wcard__tl{display:flex;align-items:flex-start;gap:1px;font-size:21px;font-weight:700;line-height:1;}
.rt-wcard__tl span{font-size:12px;}
.rt-wcard__br{position:absolute;bottom:9px;right:11px;font-size:26px;line-height:1;}
.rt-winner__hand{font-size:15px;font-weight:700;color:#efe9ff;padding:4px 16px;border-radius:999px;
  background:rgba(120,92,210,.28);border:1px solid rgba(160,140,240,.45);animation:rt-fade-up .5s ease .6s both;}
.rt-winner__amt{font-size:26px;font-weight:800;color:#3ddc97;text-shadow:0 0 18px rgba(61,220,151,.55);
  animation:rt-amt-stamp .45s cubic-bezier(.16,1.2,.3,1.4) .75s both;}
@keyframes rt-amt-stamp{0%{opacity:0;transform:scale(1.9);}100%{opacity:1;transform:scale(1);}}
.rt-chips{position:relative;height:46px;display:flex;align-items:flex-end;overflow:visible;}
.rt-stack{position:relative;filter:drop-shadow(0 5px 4px rgba(0,0,0,.5));}
.rt-disc{position:absolute;left:0;border-radius:50%;}
.rt-board{position:absolute;top:522px;left:50%;transform:translateX(-50%);display:flex;gap:12px;z-index:4;perspective:1400px;}
.rt-card-slot{width:86px;height:121px;position:relative;}
/* ── Community-card deal (ported 1:1 from the mockup) ──────────────────────────
   Each board card slides in STRAIGHT (no tilt) from an offset that depends on its
   slot — the flop from the right/above, the turn & river from the left with a
   little overshoot bounce — while a 3D flip reveals the face. The turn & river
   also SHAKE the whole table (see .rt-table--shake) as they land: the mockup's
   "earthquake". The perspective lives on .rt-board so the flip reads in 3D. */
.rt-card{width:86px;height:121px;background:#fff;border-radius:12px;padding:11px 13px;position:absolute;inset:0;box-shadow:0 20px 36px rgba(0,0,0,.5),0 4px 8px rgba(0,0,0,.4);}
.rt-card--empty{background:none;border:1.5px dashed rgba(150,130,235,.28);box-shadow:none;display:grid;place-items:center;padding:0;position:relative;}
/* two card faces */
.rt-card__face{backface-visibility:hidden;-webkit-backface-visibility:hidden;transform:rotateY(0deg);}
.rt-card__back{backface-visibility:hidden;-webkit-backface-visibility:hidden;transform:rotateY(180deg);
  background:linear-gradient(150deg,#8b6bff,#4a2fb0);
  border:1px solid rgba(255,255,255,.3);}
.rt-card__back::after{content:"";position:absolute;inset:6px;border-radius:8px;
  border:1.5px solid rgba(255,255,255,.28);
  background:radial-gradient(circle at 50% 50%,rgba(255,255,255,.10),transparent 62%);}
.rt-cardflip{position:absolute;inset:0;transform-style:preserve-3d;}

/* FLY-IN layer — straight slide from an offset, matching the mockup's flopIn* */
.rt-fly{position:absolute;inset:0;z-index:6;will-change:transform,opacity;}
.rt-fly--1{animation:rt-flyin-r196 .9s cubic-bezier(.34,1.2,.5,1) both;}
.rt-fly--2{animation:rt-flyin-r98  .9s cubic-bezier(.34,1.2,.5,1) both;}
.rt-fly--3{animation:rt-flyin-top  .9s cubic-bezier(.34,1.2,.5,1) both;}
.rt-fly--4{animation:rt-flyin-l98  1.05s cubic-bezier(.34,1.2,.5,1) both;z-index:7;}
.rt-fly--5{animation:rt-flyin-l196 1.05s cubic-bezier(.34,1.2,.5,1) both;z-index:7;}
/* flop: enter from the right / straight above, land flat (no rotation) */
@keyframes rt-flyin-r196{0%{opacity:0;transform:translate(196px,-92px) scale(.4);}22%{opacity:1;}100%{opacity:1;transform:translate(0,0) scale(1);}}
@keyframes rt-flyin-r98 {0%{opacity:0;transform:translate(98px,-92px) scale(.4);} 22%{opacity:1;}100%{opacity:1;transform:translate(0,0) scale(1);}}
@keyframes rt-flyin-top {0%{opacity:0;transform:translate(0,-92px) scale(.4);}   22%{opacity:1;}100%{opacity:1;transform:translate(0,0) scale(1);}}
/* turn/river: enter from the left, overshoot then settle (bounce) — flopIn4/5 */
@keyframes rt-flyin-l98{
  0%  {opacity:0;transform:translate(-98px,-92px) scale(.45);}
  18% {opacity:1;transform:translate(-49px,-46px) scale(1.15);}
  46% {opacity:1;transform:translate(0,0) scale(.82) rotate(-3deg);}
  64% {transform:translate(0,0) scale(1.08) rotate(2deg);}
  82% {transform:translate(0,0) scale(.97) rotate(-1deg);}
  100%{opacity:1;transform:translate(0,0) scale(1) rotate(0deg);}
}
@keyframes rt-flyin-l196{
  0%  {opacity:0;transform:translate(-196px,-92px) scale(.45);}
  18% {opacity:1;transform:translate(-98px,-46px) scale(1.15);}
  46% {opacity:1;transform:translate(0,0) scale(.8) rotate(3deg);}
  64% {transform:translate(0,0) scale(1.1) rotate(-2deg);}
  82% {transform:translate(0,0) scale(.96) rotate(1deg);}
  100%{opacity:1;transform:translate(0,0) scale(1) rotate(0deg);}
}

/* FLIP layer — back → face, staggered so the reveal completes as the card lands.
   Matches the mockup's flopFlip*: flip a touch before the slide finishes. */
.rt-bflip{will-change:transform;}
.rt-bflip--1,.rt-bflip--2,.rt-bflip--3{animation:rt-bflip-flop .9s cubic-bezier(.5,0,.4,1) both;}
.rt-bflip--4,.rt-bflip--5{animation:rt-bflip-tr 1.05s cubic-bezier(.5,0,.4,1) both;}
@keyframes rt-bflip-flop{0%{transform:rotateY(180deg);}55%{transform:rotateY(0deg);}100%{transform:rotateY(0deg);}}
@keyframes rt-bflip-tr{0%{transform:rotateY(180deg);}42%{transform:rotateY(0deg);}100%{transform:rotateY(0deg);}}
.rt-card__tl{display:flex;align-items:flex-start;gap:1px;font-size:24px;font-weight:700;line-height:1;position:absolute;top:11px;left:13px;}
.rt-card__tl span{font-size:14px;}
.rt-card__br{position:absolute;bottom:11px;right:13px;font-size:31px;line-height:1;}
.rt-seat{position:absolute;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:9px;z-index:5;
  animation:rt-seat-in .45s cubic-bezier(.2,.8,.3,1) both;}
@keyframes rt-seat-in{0%{opacity:0;transform:translateX(-50%) scale(.82);}100%{opacity:1;transform:translateX(-50%) scale(1);}}
/* status pill cross-fades/pops when the action changes (Called → Raised → …) */
.rt-pill{padding:4px 13px;border-radius:999px;font-size:12px;font-weight:500;animation:rt-pill-in .3s cubic-bezier(.2,.9,.3,1.2) both;transition:color .25s ease, background .25s ease;}
@keyframes rt-pill-in{0%{opacity:0;transform:translateY(4px) scale(.85);}100%{opacity:1;transform:translateY(0) scale(1);}}
/* Folding eases out (dim + slight shrink + desaturate) instead of snapping. */
.rt-avatarwrap{position:relative;transition:opacity .35s ease, transform .35s ease, filter .35s ease;}
/* The active-player glow now SLIDES around the table as the turn moves. */
.rt-avatar{position:relative;border-radius:50%;overflow:hidden;display:grid;place-items:center;transition:box-shadow .35s cubic-bezier(.3,.7,.3,1);}
.rt-avatar__fallback{position:absolute;inset:0;display:grid;place-items:center;z-index:0;}
.rt-avatar__video{position:absolute;inset:0;width:100%!important;height:100%!important;object-fit:cover;border-radius:50%;z-index:1;background:#0b0c16;}
.rt-avatar__video video{width:100%!important;height:100%!important;object-fit:cover;border-radius:50%;}
.rt-avatar__img{width:100%;height:100%;object-fit:cover;}
.rt-avatar__ini{font-size:44px;font-weight:700;color:rgba(255,255,255,.92);}
.rt-ring{position:absolute;top:-9px;left:-9px;transform:rotate(-90deg);pointer-events:none;}
.rt-timer{position:absolute;bottom:8px;left:50%;transform:translateX(-50%);padding:3px 11px;border-radius:999px;background:rgba(8,10,20,.8);border:1px solid;font-size:13px;font-weight:700;pointer-events:none;}
.rt-seatcards{position:absolute;bottom:-4px;}
.rt-seatcards--r{right:-28px;}
.rt-seatcards--l{left:-28px;}
.rt-seatcard{position:relative;width:46px;height:64px;background:#fff;border-radius:8px;transform:rotate(-11deg);box-shadow:0 9px 18px rgba(0,0,0,.55);display:grid;place-items:center;}
.rt-seatcards--l .rt-seatcard{transform:rotate(11deg);}
.rt-seatcard--behind{position:absolute;transform:rotate(-22deg);left:-8px;top:4px;}
.rt-seatcards--l .rt-seatcard--behind{transform:rotate(22deg);left:auto;right:-8px;}
.rt-seatcard__pips{position:relative;display:inline-block;width:20px;height:12px;transform:rotate(11deg);}
.rt-seatcards--l .rt-seatcard__pips{transform:rotate(-11deg);}
.rt-pip{position:absolute;top:0;width:12px;height:12px;border-radius:50%;}
.rt-pip--a{left:0;background:#c9cbe0;}
.rt-pip--b{left:8px;background:#fff;border:1.5px solid #c9cbe0;}
/* Revealed hole cards — face-up mini cards that FLIP UP into view with a glow. */
.rt-seatcards--reveal{z-index:6;}
.rt-seatcard--face{background:#fff;box-shadow:0 10px 22px rgba(0,0,0,.6),0 0 18px rgba(230,200,119,.4);}
.rt-seatcard--face .rt-seatcard__rank{display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1;font-weight:800;font-size:17px;transform:rotate(11deg);}
.rt-seatcards--l .rt-seatcard--face .rt-seatcard__rank{transform:rotate(-11deg);}
.rt-seatcard--face .rt-seatcard__rank b{font-size:14px;font-weight:800;}
/* The flip: card starts edge-on face-down and rotates up to face-up + a small pop. */
.rt-seatcard--flip{transform-style:preserve-3d;animation:rt-seatflip .55s cubic-bezier(.2,.85,.3,1.05) both;}
@keyframes rt-seatflip{
  0%  {opacity:0;transform:rotateY(-180deg) rotate(-11deg) translateY(10px) scale(.7);}
  55% {opacity:1;transform:rotateY(0deg) rotate(-11deg) translateY(-4px) scale(1.14);}
  100%{opacity:1;transform:rotateY(0deg) rotate(-11deg) translateY(0) scale(1);}
}
.rt-seatcards--l .rt-seatcard--flip{animation-name:rt-seatflip-l;}
@keyframes rt-seatflip-l{
  0%  {opacity:0;transform:rotateY(180deg) rotate(11deg) translateY(10px) scale(.7);}
  55% {opacity:1;transform:rotateY(0deg) rotate(11deg) translateY(-4px) scale(1.14);}
  100%{opacity:1;transform:rotateY(0deg) rotate(11deg) translateY(0) scale(1);}
}
.rt-seatcard--face.rt-seatcard--behind{position:absolute;left:-8px;top:4px;}
.rt-seatcards--l .rt-seatcard--face.rt-seatcard--behind{left:auto;right:-8px;}
.rt-seatmeta{display:flex;flex-direction:column;align-items:center;gap:5px;margin-top:2px;}
.rt-seatname{display:flex;align-items:center;gap:8px;font-size:17px;font-weight:600;letter-spacing:-.2px;}
.rt-dchip{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;border:1.5px solid #565a75;font-size:11px;font-weight:500;color:#b9bad0;}
.rt-buyinbadge{padding:2px 9px;border-radius:999px;font-size:11px;font-weight:600;color:#c9b6ff;background:rgba(120,92,210,.2);border:1px solid rgba(160,140,240,.34);white-space:nowrap;}
.rt-seatstats{display:flex;align-items:center;gap:10px;}
.rt-chipcount{display:flex;align-items:center;gap:7px;font-size:18px;font-weight:600;color:#e2e2ee;}
.rt-betcount{display:flex;align-items:center;gap:6px;font-size:18px;font-weight:600;color:#fff;padding:5px 13px;background:rgba(255,255,255,.09);border-radius:999px;}
.rt-win{font-size:15px;font-weight:700;color:#3ddc97;}
.rt-hero-cards{position:absolute;bottom:94px;left:50%;transform:translateX(-50%);z-index:5;width:250px;height:176px;}
.rt-herocard{position:absolute;width:105px;height:147px;background:#fff;border-radius:15px;padding:14px 16px;box-shadow:0 26px 48px rgba(0,0,0,.6),0 8px 14px rgba(0,0,0,.4);}
/* Your cards slide up from the bottom edge and fan into their rotations. */
.rt-herocard--l{left:44px;bottom:0;transform:rotate(-13deg);animation:rt-hero-l .5s cubic-bezier(.2,.85,.3,1.05) both;}
.rt-herocard--r{right:36px;bottom:6px;transform:rotate(5deg);animation:rt-hero-r .5s cubic-bezier(.2,.85,.3,1.05) .08s both;}
@keyframes rt-hero-l{0%{opacity:0;transform:translateY(70px) rotate(6deg) scale(.85);}100%{opacity:1;transform:translateY(0) rotate(-13deg) scale(1);}}
@keyframes rt-hero-r{0%{opacity:0;transform:translateY(70px) rotate(-6deg) scale(.85);}100%{opacity:1;transform:translateY(0) rotate(5deg) scale(1);}}
.rt-herocard--back{background:linear-gradient(150deg,#8b6bff,#4a2fb0);border:1px solid rgba(255,255,255,.3);}
.rt-herocard__tl{display:flex;align-items:flex-start;gap:2px;font-size:30px;font-weight:700;line-height:1;}
.rt-herocard__tl span{font-size:18px;}
.rt-herocard__br{position:absolute;bottom:14px;right:16px;font-size:39px;line-height:1;}
.rt-bank{position:absolute;left:806px;bottom:139px;z-index:6;}
.rt-bank__inner{position:relative;width:180px;height:81px;border-radius:12px;background:rgba(16,14,26,.5);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 10px 26px rgba(0,0,0,.45);border:2.5px solid rgba(61,220,151,.5);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;}
/* On your turn the depleting ring replaces the static border. */
.rt-bank__inner--turn{border-color:rgba(61,220,151,.12);box-shadow:0 10px 26px rgba(0,0,0,.45),0 0 22px rgba(61,220,151,.28);}
.rt-bank__timer{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;}
.rt-bank__label{display:flex;align-items:center;gap:5px;font-size:10px;color:#d6b25e;font-weight:600;letter-spacing:.3px;}
.rt-bank__buyins{color:#9a9ab8;font-weight:500;}
/* Busted → re-buy overlay */
.rt-rebuy{position:absolute;inset:0;z-index:30;display:grid;place-items:center;background:rgba(8,6,16,.66);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);}
.rt-rebuy__card{display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;padding:30px 38px;border-radius:22px;
  background:linear-gradient(180deg,rgba(40,30,60,.96),rgba(20,15,34,.98));border:1px solid rgba(160,140,240,.4);
  box-shadow:0 30px 80px rgba(0,0,0,.6),0 0 60px rgba(120,92,210,.25);animation:rt-winpop .4s cubic-bezier(.2,.8,.3,1) both;}
.rt-rebuy__icon{font-size:40px;}
.rt-rebuy__title{font-size:22px;font-weight:800;color:#fff;letter-spacing:-.3px;}
.rt-rebuy__sub{font-size:14px;color:#a9a6c4;max-width:260px;}
.rt-rebuy__btn{margin-top:8px;padding:14px 30px;border-radius:14px;border:none;cursor:pointer;font-family:inherit;font-size:16px;font-weight:700;color:#0a0713;
  background:linear-gradient(180deg,#3ddc97,#26b87c);box-shadow:0 10px 26px rgba(61,220,151,.4);transition:filter .12s ease,transform .1s ease;}
.rt-rebuy__btn:hover{filter:brightness(1.08);transform:translateY(-1px);}
.rt-rebuy__btn:active{transform:translateY(0);}
.rt-rebuy__count{font-size:13px;color:#9a9ab8;margin-top:4px;}
.rt-rebuy__count b{color:#e6c877;}
.rt-bank__row{display:flex;align-items:center;gap:8px;}
.rt-bank__coins{display:flex;align-items:center;gap:6px;font-size:15px;color:#c9cbe0;padding:3px 9px;background:rgba(255,255,255,.06);border-radius:999px;}
.rt-bank__amt{font-size:26px;font-weight:600;letter-spacing:-1px;line-height:.9;}
.rt-handread{position:absolute;left:404px;bottom:150px;z-index:6;display:flex;align-items:center;gap:10px;}
.rt-handread__pct{font-size:26px;font-weight:500;color:#3ddc97;letter-spacing:-.5px;line-height:1;}
.rt-handread__label{font-size:17px;font-weight:500;color:#e2e2ee;white-space:nowrap;}
.rt-selfcam{position:absolute;left:34px;bottom:22px;width:214px;height:160px;border-radius:16px;overflow:hidden;background:#12131f;border:1px solid #24263a;box-shadow:0 18px 40px rgba(0,0,0,.45);z-index:5;}
.rt-selfcam__ph{position:absolute;inset:0;width:100%;height:100%;display:grid;place-items:center;color:#565a75;font-size:13px;z-index:0;}
.rt-selfcam__ph--muted{display:flex;flex-direction:column;gap:6px;color:#6a6e8c;text-align:center;padding:0 14px;}
.rt-selfcam__ph--muted span{font-size:13px;font-weight:600;color:#8b8fae;}
.rt-selfcam__ph--muted small{font-size:11px;color:#565a75;}
/* Big obvious "enable camera" target that fills the tile when the cam is off. */
.rt-selfcam__enable{position:absolute;inset:0;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;
  border:none;cursor:pointer;font-family:inherit;color:#c9cbe0;text-align:center;padding:0 14px;
  background:linear-gradient(160deg,rgba(58,48,92,.5),rgba(18,19,31,.85));transition:background .16s ease,color .16s ease;}
.rt-selfcam__enable:hover:not(:disabled){background:linear-gradient(160deg,rgba(120,92,210,.55),rgba(28,24,48,.9));color:#fff;}
.rt-selfcam__enable span{font-size:14px;font-weight:700;}
.rt-selfcam__enable small{font-size:11px;color:#9a9ab8;line-height:1.3;}
.rt-selfcam__enable:disabled{cursor:progress;opacity:.75;}
.rt-selfcam__video{position:absolute;inset:0;width:100%!important;height:100%!important;object-fit:cover;z-index:1;background:#12131f;}
.rt-selfcam__video video{width:100%!important;height:100%!important;object-fit:cover;}
.rt-selfcam__tag{position:absolute;left:12px;top:12px;display:flex;align-items:center;gap:7px;padding:5px 11px;border-radius:999px;background:rgba(8,8,16,.62);backdrop-filter:blur(4px);font-size:12px;font-weight:600;pointer-events:none;}
/* Mic + camera toggle buttons on the self-cam tile. */
.rt-camctrls{position:absolute;right:10px;bottom:10px;display:flex;gap:8px;z-index:4;}
.rt-cambtn{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;cursor:pointer;color:#fff;
  background:rgba(8,8,16,.66);border:1px solid rgba(255,255,255,.2);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
  transition:background .14s ease,transform .1s ease,color .14s ease,border-color .14s ease;}
.rt-cambtn:hover{transform:translateY(-1px);}
.rt-cambtn--on{color:#c6ffe0;border-color:rgba(61,220,151,.5);background:rgba(16,40,28,.72);}
.rt-cambtn--on:hover{background:rgba(24,58,40,.85);}
.rt-cambtn--off{color:#ff9aa0;border-color:rgba(255,106,114,.5);background:rgba(50,18,24,.72);}
.rt-cambtn--off:hover{background:rgba(70,26,34,.85);}
.rt-cambtn:disabled{opacity:.55;cursor:progress;transform:none;}
.rt-cambtn:active{transform:scale(.88);}
/* On-tile toggle feedback pill (sits just above the mic/cam buttons). */
.rt-avstatus{position:absolute;left:50%;bottom:54px;transform:translateX(-50%);z-index:5;
  padding:5px 13px;border-radius:999px;white-space:nowrap;pointer-events:none;
  background:rgba(8,8,16,.85);border:1px solid rgba(160,140,240,.45);
  font-size:11.5px;font-weight:600;color:#e9e7f5;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);
  animation:rt-fade-up .18s ease both;}
/* (Self-cam mic/cam toggle buttons were removed at the user's request.) */
.rt-averr{position:absolute;left:10px;right:10px;bottom:56px;z-index:4;cursor:pointer;
  padding:8px 10px;border-radius:10px;font-size:11px;line-height:1.35;font-weight:500;
  color:#ffd7da;background:rgba(60,18,26,.92);border:1px solid rgba(255,106,114,.5);
  box-shadow:0 8px 20px rgba(0,0,0,.4);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}
.rt-dot{width:7px;height:7px;border-radius:50%;background:#3ddc97;box-shadow:0 0 8px #3ddc97;}

/* ── Powers + Show Cards (floating panel, bottom-left, above the self-cam) ── */
.rt-powers{position:absolute;left:34px;bottom:198px;width:250px;z-index:6;display:flex;flex-direction:column;gap:8px;
  padding:12px;border-radius:16px;background:linear-gradient(180deg,rgba(24,20,38,.94),rgba(14,12,24,.96));
  border:1px solid rgba(124,92,255,.32);box-shadow:0 18px 40px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.06);
  backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);}
.rt-powers__title{font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#b9a6ff;}
.rt-powers__row{display:flex;flex-wrap:wrap;gap:6px;}
.rt-power{position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;min-width:66px;flex:1 0 auto;
  padding:8px 6px;border-radius:11px;cursor:pointer;color:#e9e7f6;
  background:rgba(40,34,64,.6);border:1px solid rgba(124,92,255,.28);transition:transform .12s ease,background .12s ease,border-color .12s ease;}
.rt-power:hover:not(.rt-power--off){transform:translateY(-2px);background:rgba(58,48,92,.8);border-color:rgba(155,124,255,.7);}
.rt-power--active{background:rgba(58,48,92,.9);border-color:#9b7cff;box-shadow:0 0 0 1px rgba(155,124,255,.5);}
.rt-power--off{opacity:.42;cursor:not-allowed;}
.rt-power__icon{font-size:17px;line-height:1;}
.rt-power__label{font-size:10.5px;font-weight:700;}
.rt-power__hint{font-size:8px;color:#8a8ca6;font-weight:600;}
.rt-power__vis{position:absolute;top:-6px;right:-5px;font-size:7px;font-weight:800;color:#ffcb5c;background:rgba(8,8,16,.94);padding:1px 4px;border-radius:5px;border:1px solid rgba(255,203,92,.5);}
.rt-power-pick{margin-top:2px;padding:8px;border-radius:10px;background:rgba(10,10,20,.6);border:1px solid rgba(255,255,255,.08);}
.rt-power-pick__q{font-size:11px;color:#c9cbe0;font-weight:600;}
.rt-power-pick__opts{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;}
.rt-power-pick__none{font-size:11px;color:#8a8ca6;}
.rt-power-pick__btn{padding:5px 10px;font-size:11px;font-weight:700;border-radius:8px;cursor:pointer;color:#e9e7f6;background:rgba(40,34,64,.7);border:1px solid rgba(124,92,255,.3);}
.rt-power-pick__btn:hover{background:rgba(58,48,92,.9);border-color:#9b7cff;}
.rt-power-pick__btn--cancel{color:#ff9aa2;border-color:rgba(255,106,114,.35);background:rgba(50,18,26,.6);}
.rt-showcards{display:flex;align-items:center;justify-content:center;gap:8px;padding:10px;border-radius:11px;cursor:pointer;
  font-size:12.5px;font-weight:800;letter-spacing:.02em;color:#0c1f17;
  background:linear-gradient(180deg,#4ae09b,#2fb877);border:1px solid rgba(61,220,151,.6);
  box-shadow:0 8px 20px rgba(47,184,119,.35);transition:transform .12s ease,filter .12s ease;}
.rt-showcards:hover{transform:translateY(-2px);filter:brightness(1.06);}
.rt-power--used{opacity:.55;cursor:default;background:rgba(30,26,48,.5);border-color:rgba(124,92,255,.18);}
.rt-power--used .rt-power__icon{filter:grayscale(.5);}
.rt-power__used{position:absolute;top:-6px;right:-5px;font-size:7px;font-weight:800;color:#3ddc97;background:rgba(8,8,16,.95);padding:1px 4px;border-radius:5px;border:1px solid rgba(61,220,151,.5);}

/* Peek popup — the upcoming community card, shown after using Peek. */
.rt-peek{position:absolute;left:300px;bottom:210px;z-index:9;display:flex;flex-direction:column;align-items:center;gap:8px;cursor:pointer;
  padding:16px 20px;border-radius:16px;background:linear-gradient(180deg,rgba(24,20,38,.97),rgba(12,10,22,.98));
  border:1px solid rgba(124,92,255,.5);box-shadow:0 20px 50px rgba(0,0,0,.6),0 0 30px rgba(124,92,255,.25);
  animation:rt-peekin .3s cubic-bezier(.34,1.56,.64,1);}
@keyframes rt-peekin{from{opacity:0;transform:translateY(12px) scale(.92);}}
.rt-peek__label{font-size:11px;font-weight:700;letter-spacing:.04em;color:#b9a6ff;text-transform:uppercase;}
.rt-peek__card{width:70px;height:98px;border-radius:10px;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;
  box-shadow:0 8px 20px rgba(0,0,0,.5);font-weight:800;line-height:1;}
.rt-peek__rank{font-size:30px;}
.rt-peek__suit{font-size:26px;}
.rt-peek__hint{font-size:9px;color:#6b6d85;}

/* Power confirmation toast (bottom-left, above the powers panel). */
.rt-powertoast{position:absolute;left:34px;bottom:470px;z-index:9;max-width:250px;
  padding:10px 14px;border-radius:12px;font-size:12px;font-weight:600;line-height:1.35;color:#e9e7f6;
  background:linear-gradient(180deg,rgba(58,48,92,.96),rgba(30,26,48,.97));border:1px solid rgba(155,124,255,.5);
  box-shadow:0 12px 30px rgba(0,0,0,.5);animation:rt-peekin .3s cubic-bezier(.34,1.56,.64,1);}
.rt-bottombar{position:absolute;bottom:0;left:0;right:0;height:82px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:0 40px;z-index:7;}
.rt-actions{display:flex;align-items:center;gap:16px;transition:opacity .3s ease;}
/* Tactile pill buttons: each has a tinted glass fill, a color-matched glow that
   blooms on hover, a satisfying lift + press, and a soft ring. */
.rt-act{position:relative;display:flex;align-items:center;gap:9px;font-size:18px;font-weight:600;cursor:pointer;font-family:inherit;
  padding:12px 26px;border-radius:14px;border:1px solid transparent;letter-spacing:.2px;
  background:rgba(255,255,255,.04);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
  transition:transform .16s cubic-bezier(.2,.8,.3,1), box-shadow .2s ease, background .2s ease, border-color .2s ease, filter .12s ease;
  will-change:transform;}
.rt-act:hover{transform:translateY(-3px);}
.rt-act:active{transform:translateY(-1px) scale(.97);transition-duration:.06s;}
.rt-act sup{font-size:11px;opacity:.6;margin-left:2px;font-weight:700;}
.rt-act--fold{color:#ff6a72;border-color:rgba(255,106,114,.28);background:linear-gradient(180deg,rgba(60,20,26,.5),rgba(40,14,20,.6));}
.rt-act--fold:hover{color:#ff8a90;border-color:rgba(255,106,114,.6);box-shadow:0 10px 26px rgba(0,0,0,.4),0 0 26px rgba(255,106,114,.35);}
.rt-act--raise{color:#3ddc97;border-color:rgba(61,220,151,.32);background:linear-gradient(180deg,rgba(18,40,28,.55),rgba(12,28,20,.65));}
.rt-act--raise:hover{color:#5cf0ad;border-color:rgba(61,220,151,.7);box-shadow:0 10px 26px rgba(0,0,0,.4),0 0 30px rgba(61,220,151,.42);}
.rt-act--check{color:#dfe2f2;border-color:rgba(255,255,255,.16);background:linear-gradient(180deg,rgba(40,42,64,.5),rgba(28,30,48,.6));}
.rt-act--check:hover{color:#fff;border-color:rgba(180,190,255,.5);box-shadow:0 10px 26px rgba(0,0,0,.4),0 0 26px rgba(150,165,255,.32);}
/* It's your turn → the whole bar gently breathes so your eye is drawn to it. */
.rt-actions:not(.rt-actions--off) .rt-act{animation:rt-act-breathe 2.6s ease-in-out infinite;}
.rt-actions:not(.rt-actions--off) .rt-act--raise{animation-delay:.2s;}
.rt-actions:not(.rt-actions--off) .rt-act--check{animation-delay:.4s;}
@keyframes rt-act-breathe{0%,100%{box-shadow:0 6px 18px rgba(0,0,0,.35);}50%{box-shadow:0 8px 22px rgba(0,0,0,.4),0 0 16px rgba(255,255,255,.06);}}
/* Off your turn: dim + non-interactive so you don't fire illegal actions. */
.rt-actions--off{opacity:.32;pointer-events:none;filter:saturate(.6);}
.rt-actions--off .rt-act{animation:none;}
.rt-act--disabled{opacity:.35;pointer-events:none;filter:grayscale(.4);}
/* ── Raise dialer (slider + quick sizes) ── */
.rt-dialer{position:absolute;left:270px;bottom:96px;z-index:12;width:340px;padding:15px 16px;border-radius:16px;background:rgba(12,13,24,.97);border:1px solid rgba(61,220,151,.3);box-shadow:0 22px 50px rgba(0,0,0,.7),0 0 30px rgba(61,220,151,.14);backdrop-filter:blur(10px);display:flex;flex-direction:column;gap:11px;
  transform-origin:0% 100%;animation:rt-dialer-in .28s cubic-bezier(.18,.9,.3,1.25) both;}
@keyframes rt-dialer-in{0%{opacity:0;transform:translateY(16px) scale(.9);}100%{opacity:1;transform:translateY(0) scale(1);}}
.rt-dialer__head{display:flex;align-items:baseline;justify-content:space-between;}
.rt-dialer__label{font-size:13px;color:#8a8ca6;font-weight:600;letter-spacing:.3px;text-transform:uppercase;}
.rt-dialer__amt{font-size:26px;font-weight:700;color:#3ddc97;letter-spacing:-.5px;}
.rt-dialer__range{-webkit-appearance:none;appearance:none;width:100%;height:8px;border-radius:999px;background:linear-gradient(90deg,#3ddc97 0%,#2a2b40 0%);outline:none;cursor:pointer;}
.rt-dialer__range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:22px;height:22px;border-radius:50%;background:#fff;border:3px solid #3ddc97;box-shadow:0 2px 8px rgba(0,0,0,.5);cursor:grab;margin-top:-1px;transition:transform .12s ease, box-shadow .12s ease;}
.rt-dialer__range::-webkit-slider-thumb:hover{transform:scale(1.15);box-shadow:0 2px 10px rgba(0,0,0,.5),0 0 12px rgba(61,220,151,.6);}
.rt-dialer__range:active::-webkit-slider-thumb{cursor:grabbing;transform:scale(1.25);}
.rt-dialer__range::-moz-range-thumb{width:22px;height:22px;border-radius:50%;background:#fff;border:3px solid #3ddc97;box-shadow:0 2px 8px rgba(0,0,0,.5);cursor:grab;}
.rt-dialer__marks{display:flex;justify-content:space-between;font-size:12px;color:#565a75;margin-top:-6px;}
.rt-dialer__quick{display:flex;gap:8px;}
.rt-dialer__quick button{flex:1;padding:8px 0;border-radius:10px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);color:#c9cbe0;font-size:13px;font-weight:600;font-family:inherit;cursor:pointer;transition:background .12s ease;}
.rt-dialer__quick button:hover{background:rgba(61,220,151,.18);color:#fff;}
.rt-dialer__confirm{padding:12px 0;border-radius:12px;background:linear-gradient(180deg,#3ddc97,#26b87c);border:none;color:#07130d;font-size:16px;font-weight:700;font-family:inherit;cursor:pointer;transition:filter .12s ease, transform .1s cubic-bezier(.2,.8,.3,1), box-shadow .15s ease;}
.rt-dialer__confirm:hover{filter:brightness(1.08);transform:translateY(-1px);box-shadow:0 8px 20px rgba(61,220,151,.4);}
.rt-dialer__confirm:active{transform:translateY(0) scale(.98);}
`;
