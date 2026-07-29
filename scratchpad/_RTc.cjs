const React=require("react");"use strict";
'use client';
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = RedTable;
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
const react_1 = require("react");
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
    if (!code)
        return null;
    const body = String(code).replace('card_', '');
    const suitCh = body.slice(-1).toUpperCase();
    const rank = body.slice(0, -1);
    const suit = SUIT[suitCh] || SUIT.S;
    return { rank, glyph: suit.g, color: suit.c };
}
function fmt(n) {
    if (n == null)
        return '—';
    return Number(n).toLocaleString('en-US');
}
// A short status pill per seat, mirroring the mockup's "Called / Raised / Folded
// / Checked" chips — but computed from the player's real last action / state.
function statusPill(p, isTurn) {
    if (!p)
        return null;
    if (p.folded)
        return { text: 'Folded', color: '#ff6a72', bg: '#221420', bd: 'rgba(255,106,114,.28)' };
    if (isTurn)
        return { text: 'To act', color: '#3ddc97', bg: '#122318', bd: 'rgba(61,220,151,.28)' };
    const a = (p.lastAction || '').toLowerCase();
    if (a.startsWith('rais') || a.startsWith('bet') || a.includes('all'))
        return { text: cap(p.lastAction), color: '#3ddc97', bg: '#122318', bd: 'rgba(61,220,151,.28)' };
    if (a.startsWith('call'))
        return { text: 'Called', color: '#8b9dff', bg: '#191a2e', bd: 'rgba(139,157,255,.25)' };
    if (a.startsWith('check'))
        return { text: 'Checked', color: '#c9cbe0', bg: '#191a2e', bd: 'rgba(255,255,255,.12)' };
    if (a)
        return { text: cap(p.lastAction), color: '#c9cbe0', bg: '#191a2e', bd: 'rgba(255,255,255,.12)' };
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
// The mockup's five fixed non-hero seat anchors, taken directly from its pixel
// positions on the 1300×955 canvas (seat container top/left → % of BASE):
//   Ava top-center 50%,58px · Tom upper-left 252,88 · Joe upper-right 1048,88
//   Max lower-left 142,402 · Sam lower-right 1158,402. Hero renders bottom-center.
const SAT_ANCHORS = [
    { leftPx: 650, topPx: 58, size: 160 }, // top center  (Ava)
    { leftPx: 252, topPx: 88, size: 160 }, // upper-left  (Tom)
    { leftPx: 1048, topPx: 88, size: 160 }, // upper-right (Joe)
    { leftPx: 142, topPx: 402, size: 160 }, // lower-left  (Max)
    { leftPx: 1158, topPx: 402, size: 160 }, // lower-right (Sam)
    // extras only used if a table ever seats more than 6 (kept off the felt edges)
    { leftPx: 430, topPx: 76, size: 150 },
    { leftPx: 870, topPx: 76, size: 150 },
    { leftPx: 78, topPx: 286, size: 150 },
    { leftPx: 1222, topPx: 286, size: 150 },
];
function RedTable({ game, room, youSeat, deadlineAt = 0, turnSeconds = 30, onAct, onUsePower, // reserved: keeps parity with the seated actions block
SelfCam = null, // optional node for the bottom-left self camera slot
 }) {
    const stageRef = (0, react_1.useRef)(null);
    const [scale, setScale] = (0, react_1.useState)(1);
    // Scale the fixed-size canvas to fit whatever space the table area gives us,
    // preserving aspect ratio (the mockup's own approach was FIT-to-contain).
    (0, react_1.useEffect)(() => {
        const el = stageRef.current;
        if (!el)
            return;
        const fit = () => {
            const { width, height } = el.getBoundingClientRect();
            if (!width || !height)
                return;
            setScale(Math.min(width / BASE_W, height / BASE_H));
        };
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    // ── Live countdown, ticking off the server deadline (not a fake loop). ──────
    const [now, setNow] = (0, react_1.useState)(() => Date.now());
    (0, react_1.useEffect)(() => {
        if (!deadlineAt)
            return;
        const id = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(id);
    }, [deadlineAt]);
    const engineBySeat = (0, react_1.useMemo)(() => {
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
    // Winners (for showdown "+chips" flourishes), by seat.
    const winnersBySeat = {};
    (game?.winners || []).forEach((w) => { winnersBySeat[w.seat] = (winnersBySeat[w.seat] || 0) + w.amount; });
    // Timer maths for whoever is currently to act.
    const toActSeat = game?.toActSeat;
    const secsLeft = deadlineAt ? Math.max(0, Math.ceil((deadlineAt - now) / 1000)) : null;
    const total = turnSeconds || 30;
    const ringLen = 528; // 2πr for r=84 in the mockup ring
    const ringOffset = secsLeft != null ? (ringLen * (total - secsLeft) / total) : ringLen;
    const timerText = secsLeft != null ? `0:${String(Math.min(secsLeft, 99)).padStart(2, '0')}` : '';
    const wild = (game?.config?.variant?.wildRanks?.length || 0) > 0;
    const board = game?.board || [];
    const isMyTurn = toActSeat === youSeat && game?.street !== 'showdown';
    // Hero action affordances (drives the mockup's Fold / Raise / Check bar).
    const canCheck = heroP ? Math.max(0, (game.currentBet || 0) - (heroP.bet || 0)) === 0 : true;
    const minRaiseTotal = (game?.currentBet || 0) + (game?.minRaise || game?.config?.variant?.bigBlind || 20);
    return (React.createElement("div", { className: "rt-root", ref: stageRef },
        React.createElement("style", null, CSS),
        React.createElement("div", { className: "rt-canvas", style: { transform: `scale(${scale})` } },
            React.createElement("div", { className: "rt-table" },
                React.createElement("div", { className: "rt-felt" }),
                React.createElement("div", { className: "rt-glow-top" }),
                React.createElement("div", { className: "rt-topbar" },
                    React.createElement("div", { className: "rt-brand" },
                        React.createElement("span", { className: "rt-brand__icon" },
                            React.createElement("svg", { width: "17", height: "17", viewBox: "0 0 24 24", fill: "#e6c877" },
                                React.createElement("path", { d: "M12 2C9 6 4 8.2 4 12.8A4.6 4.6 0 0 0 11 16.7V19H8v2.2h8V19h-3v-2.3a4.6 4.6 0 0 0 7-3.9C20 8.2 15 6 12 2z" }))),
                        "Straight Flush"),
                    React.createElement("div", null),
                    React.createElement("div", null)),
                React.createElement("div", { className: "rt-lefttools" },
                    React.createElement("svg", { width: "22", height: "22", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8" },
                        React.createElement("circle", { cx: "12", cy: "12", r: "3" }),
                        React.createElement("path", { d: "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" })),
                    React.createElement("svg", { width: "22", height: "22", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8" },
                        React.createElement("path", { d: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" })),
                    React.createElement("svg", { width: "22", height: "22", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8" },
                        React.createElement("path", { d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" }),
                        React.createElement("circle", { cx: "9", cy: "7", r: "4" }),
                        React.createElement("line", { x1: "17", y1: "8", x2: "22", y2: "13" }),
                        React.createElement("line", { x1: "22", y1: "8", x2: "17", y2: "13" }))),
                React.createElement("div", { className: "rt-righttool" },
                    React.createElement("svg", { width: "24", height: "24", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8" },
                        React.createElement("polygon", { points: "11 5 6 9 2 9 2 15 6 15 11 19 11 5" }),
                        React.createElement("path", { d: "M15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14" }))),
                React.createElement("div", { className: "rt-pot" },
                    React.createElement("div", { className: "rt-pot__label" },
                        React.createElement("svg", { width: "18", height: "18", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8" },
                            React.createElement("ellipse", { cx: "12", cy: "6", rx: "8", ry: "2.6" }),
                            React.createElement("path", { d: "M4 6v6c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6V6" }),
                            React.createElement("path", { d: "M4 12v6c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6v-6" })),
                        "Pot"),
                    React.createElement("div", { className: "rt-pot__row" },
                        React.createElement(ChipStacks, { amount: potTotal }),
                        React.createElement("div", { className: "rt-pot__pill" },
                            React.createElement("div", { className: "rt-pot__amt" }, fmt(potTotal))))),
                React.createElement("div", { className: "rt-board" }, [0, 1, 2, 3, 4].map((i) => {
                    const c = parseCard(board[i]);
                    const rot = [-4, 1, 6, 0, 0][i];
                    if (!c) {
                        return (React.createElement("div", { key: i, className: "rt-card rt-card--empty" },
                            React.createElement("svg", { width: "24", height: "24", viewBox: "0 0 24 24", fill: "rgba(228,140,140,.18)" },
                                React.createElement("circle", { cx: "9", cy: "12", r: "6" }),
                                React.createElement("circle", { cx: "15", cy: "12", r: "6" }))));
                    }
                    return (React.createElement("div", { key: i, className: "rt-card", style: { transform: `rotate(${rot}deg)` } },
                        React.createElement("div", { className: "rt-card__tl", style: { color: c.color } },
                            c.rank,
                            React.createElement("span", null, c.glyph)),
                        React.createElement("div", { className: "rt-card__br", style: { color: c.color } }, c.glyph)));
                })),
                satellites.map((seat, i) => {
                    const a = SAT_ANCHORS[i] || SAT_ANCHORS[SAT_ANCHORS.length - 1];
                    const anchor = { left: (a.leftPx / BASE_W) * 100, top: (a.topPx / BASE_H) * 100, size: a.size };
                    const p = engineBySeat[seat.index];
                    const isTurn = toActSeat === seat.index;
                    const isButton = game?.button === seat.index;
                    const pill = statusPill(p, isTurn);
                    const win = winnersBySeat[seat.index];
                    const grad = AVATAR_GRADIENTS[(seat.index + 1) % AVATAR_GRADIENTS.length];
                    const rightSide = a.leftPx > BASE_W / 2;
                    return (React.createElement(Seat, { key: seat.index, seat: seat, p: p, anchor: anchor, grad: grad, pill: pill, isTurn: isTurn, isButton: isButton, rightSide: rightSide, win: win, timerText: isTurn ? timerText : null, ringOffset: isTurn ? ringOffset : null, ringLen: ringLen }));
                }),
                hero && (React.createElement(React.Fragment, null,
                    React.createElement("div", { className: "rt-hero-cards" }, heroP?.hole?.length ? heroP.hole.slice(0, 2).map((code, idx) => {
                        const c = parseCard(code);
                        const isLeft = idx === 0;
                        if (!c) {
                            return React.createElement("div", { key: idx, className: `rt-herocard ${isLeft ? 'rt-herocard--l' : 'rt-herocard--r'} rt-herocard--back` });
                        }
                        return (React.createElement("div", { key: idx, className: `rt-herocard ${isLeft ? 'rt-herocard--l' : 'rt-herocard--r'}` },
                            React.createElement("div", { className: "rt-herocard__tl", style: { color: c.color } },
                                c.rank,
                                React.createElement("span", null, c.glyph)),
                            !isLeft && React.createElement("div", { className: "rt-herocard__br", style: { color: c.color } }, c.glyph)));
                    }) : (React.createElement(React.Fragment, null,
                        React.createElement("div", { className: "rt-herocard rt-herocard--l rt-herocard--back" }),
                        React.createElement("div", { className: "rt-herocard rt-herocard--r rt-herocard--back" })))),
                    React.createElement("div", { className: "rt-bank" },
                        React.createElement("div", { className: "rt-bank__inner" },
                            React.createElement("div", { className: "rt-bank__label" },
                                React.createElement("svg", { width: "12", height: "12", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8" },
                                    React.createElement("path", { d: "M4 8h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8Z" }),
                                    React.createElement("path", { d: "M4 8V6a2 2 0 0 1 2-2h9l5 4" }),
                                    React.createElement("circle", { cx: "16", cy: "14", r: "1.4", fill: "currentColor" })),
                                "Your Bank"),
                            React.createElement("div", { className: "rt-bank__amt" }, fmt(heroP ? heroP.stack : hero.stack)))),
                    heroP?.handLabel && !heroP.folded && (React.createElement("div", { className: "rt-handread" },
                        React.createElement("div", { className: "rt-handread__label" }, heroP.handLabel))))),
                React.createElement("div", { className: "rt-selfcam" },
                    SelfCam || React.createElement("div", { className: "rt-selfcam__ph" }, "Your camera"),
                    React.createElement("div", { className: "rt-selfcam__tag" },
                        React.createElement("span", { className: "rt-dot" }),
                        " You")),
                React.createElement("div", { className: "rt-bottombar" },
                    React.createElement("div", null),
                    React.createElement("div", { className: "rt-actions" },
                        React.createElement("div", { className: "rt-act rt-act--fold", onClick: () => onAct?.('fold') },
                            React.createElement("svg", { width: "21", height: "21", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8" },
                                React.createElement("rect", { x: "4", y: "5", width: "12", height: "15", rx: "2" }),
                                React.createElement("path", { d: "M8 3h10a2 2 0 0 1 2 2v12" })),
                            "Fold",
                            React.createElement("sup", null, "F")),
                        React.createElement("div", { className: "rt-act rt-act--raise", onClick: () => onAct?.(canCheck ? 'bet' : 'raise', minRaiseTotal) },
                            React.createElement("svg", { width: "21", height: "21", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8" },
                                React.createElement("path", { d: "M12 19V6M5 12l7-7 7 7" }),
                                React.createElement("path", { d: "M5 19h14", opacity: ".5" })),
                            "Raise",
                            React.createElement("sup", null, "R")),
                        React.createElement("div", { className: "rt-act rt-act--check", onClick: () => onAct?.(canCheck ? 'check' : 'call') },
                            React.createElement("svg", { width: "21", height: "21", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8" },
                                React.createElement("path", { d: "M4 8h13l-3-3M20 16H7l3 3" })),
                            "Check",
                            React.createElement("sup", null, "C"))),
                    React.createElement("div", null))))));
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
    return (React.createElement("div", { className: "rt-seat", style: { left: `${anchor.left}%`, top: `${anchor.top}%` } },
        pill && (React.createElement("div", { className: "rt-pill", style: { color: pill.color, background: pill.bg, border: `1px solid ${pill.bd}` } }, pill.text)),
        React.createElement("div", { className: "rt-avatarwrap", style: { width: size, height: size, opacity: folded ? 0.55 : 1 } },
            React.createElement("div", { className: "rt-avatar", style: {
                    width: size, height: size, background: grad,
                    boxShadow: isTurn
                        ? `0 18px 36px rgba(0,0,0,.4),0 0 0 3px ${turnColor}8c,0 0 34px ${turnColor}4d`
                        : '0 18px 36px rgba(0,0,0,.4)',
                } }, seat.occupant?.avatar
                ? React.createElement("img", { src: seat.occupant.avatar, alt: "", className: "rt-avatar__img" })
                : React.createElement("span", { className: "rt-avatar__ini" }, initials)),
            isTurn && ringOffset != null && (React.createElement(React.Fragment, null,
                React.createElement("svg", { width: size + 18, height: size + 18, viewBox: `0 0 ${size + 18} ${size + 18}`, className: "rt-ring" },
                    React.createElement("circle", { cx: (size + 18) / 2, cy: (size + 18) / 2, r: "84", fill: "none", stroke: "rgba(255,255,255,.10)", strokeWidth: "5", transform: `scale(${(size + 18) / 178})`, style: { transformOrigin: 'center' } }),
                    React.createElement("circle", { cx: (size + 18) / 2, cy: (size + 18) / 2, r: "84", fill: "none", stroke: turnColor, strokeWidth: "5", strokeLinecap: "round", strokeDasharray: ringLen, strokeDashoffset: ringOffset, transform: `scale(${(size + 18) / 178})`, style: { transformOrigin: 'center', filter: `drop-shadow(0 0 6px ${turnColor})`, transition: 'stroke-dashoffset .25s linear' } })),
                timerText && React.createElement("div", { className: "rt-timer", style: { color: turnColor, borderColor: `${turnColor}99` } }, timerText))),
            React.createElement("div", { className: `rt-seatcards ${rightSide ? 'rt-seatcards--l' : 'rt-seatcards--r'}` },
                React.createElement("div", { className: "rt-seatcard rt-seatcard--behind" }),
                React.createElement("div", { className: "rt-seatcard" },
                    React.createElement("span", { className: "rt-seatcard__pips" },
                        React.createElement("span", { className: "rt-pip rt-pip--a" }),
                        React.createElement("span", { className: "rt-pip rt-pip--b" }))))),
        React.createElement("div", { className: "rt-seatmeta" },
            React.createElement("div", { className: "rt-seatname" },
                name,
                isButton && React.createElement("span", { className: "rt-dchip" }, "D")),
            React.createElement("div", { className: "rt-seatstats" },
                React.createElement("div", { className: "rt-chipcount" },
                    React.createElement("svg", { width: "15", height: "15", viewBox: "0 0 24 24", fill: "none", stroke: "#8a8ca6", strokeWidth: "1.8" },
                        React.createElement("ellipse", { cx: "12", cy: "6", rx: "8", ry: "2.6" }),
                        React.createElement("path", { d: "M4 6v6c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6V6" }),
                        React.createElement("path", { d: "M4 12v6c0 1.4 3.6 2.6 8 2.6s8-1.2 8-2.6v-6" })),
                    fmt(stack)),
                bet > 0 && (React.createElement("div", { className: "rt-betcount" },
                    React.createElement("svg", { width: "16", height: "16", viewBox: "0 0 24 24", fill: "#8a8ca6" },
                        React.createElement("circle", { cx: "9", cy: "12", r: "6", opacity: ".55" }),
                        React.createElement("circle", { cx: "15", cy: "12", r: "6" })),
                    fmt(bet)))),
            win > 0 && React.createElement("div", { className: "rt-win" },
                "+",
                fmt(win)))));
}
// ── Poker chip stacks whose height scales with the pot (ported from the mockup's
//    buildChips, made deterministic — no Math.random). ───────────────────────
function ChipStacks({ amount }) {
    const tops = ['#e8922e', '#2c2c34', '#7b5cff', '#f5c542', '#e5484d', '#3a7bd5'];
    let nStacks;
    if (amount < 1500)
        nStacks = 2;
    else if (amount < 5000)
        nStacks = 3;
    else if (amount < 12000)
        nStacks = 4;
    else if (amount < 30000)
        nStacks = 5;
    else
        nStacks = 6;
    if (amount <= 0)
        nStacks = 1;
    const tall = Math.max(6, Math.min(30, Math.round(amount / 650)));
    const tallIndex = Math.min(nStacks - 1, Math.floor(nStacks / 2));
    const heights = [];
    for (let i = 0; i < nStacks; i++)
        heights.push(i === tallIndex ? tall : 3 + ((i * 2) % 5));
    const step = 4.2, discH = 12, discW = 36;
    return (React.createElement("div", { className: "rt-chips" }, heights.map((h, si) => (React.createElement("div", { key: si, className: "rt-stack", style: { width: discW, height: (h - 1) * step + discH, marginLeft: si === 0 ? 0 : -16 } }, Array.from({ length: h }).map((_, i) => {
        const isCap = i === h - 1;
        return (React.createElement("div", { key: i, className: "rt-disc", style: {
                bottom: i * step, width: discW, height: discH,
                background: isCap ? tops[si % tops.length] : 'linear-gradient(90deg,#a6a6b3 0%,#f7f7fb 28%,#ffffff 52%,#c4c4d0 100%)',
                boxShadow: isCap ? 'inset 0 0 0 3px rgba(255,255,255,.4), 0 1px 2px rgba(0,0,0,.4)' : '0 1px 0 rgba(0,0,0,.14)',
                border: isCap ? '1px solid rgba(0,0,0,.18)' : 'none',
            } }));
    }))))));
}
// ── Self-contained styles (namespaced rt-*), faithful to the mockup. ─────────
const CSS = `
.rt-root{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden;background:#0b0c16;font-family:'Poppins',system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;}
.rt-canvas{width:${BASE_W}px;height:${BASE_H}px;flex:none;transform-origin:center;}
.rt-table{position:relative;width:${BASE_W}px;height:${BASE_H}px;overflow:hidden;background:linear-gradient(180deg,#0f1020 0%,#0b0c16 100%);color:#fff;}
.rt-felt{position:absolute;top:210px;left:50%;transform:translateX(-50%);width:1560px;height:1180px;border-radius:50%;background:radial-gradient(ellipse 60% 44% at 50% 6%, rgba(205,70,70,.30), rgba(20,18,40,0) 60%), linear-gradient(180deg,#181a2e,#101122);border-top:1px solid rgba(240,150,150,.16);box-shadow:inset 0 60px 130px -50px rgba(210,80,80,.35);pointer-events:none;}
.rt-glow-top{position:absolute;top:-140px;left:50%;transform:translateX(-50%);width:900px;height:600px;background:radial-gradient(ellipse at center, rgba(228,92,92,.28), transparent 60%);pointer-events:none;}
.rt-topbar{position:absolute;top:0;left:0;right:0;height:74px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:0 34px;z-index:7;}
.rt-brand{display:flex;align-items:center;gap:11px;font-size:20px;font-weight:700;letter-spacing:-.4px;}
.rt-brand__icon{display:grid;place-items:center;width:32px;height:32px;border-radius:9px;background:linear-gradient(145deg,#2a2b40,#14141f);border:1px solid rgba(214,178,94,.55);box-shadow:0 4px 12px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.06);}
.rt-lefttools{position:absolute;top:104px;left:34px;display:flex;flex-direction:column;gap:20px;z-index:7;color:#565a75;}
.rt-righttool{position:absolute;top:104px;right:34px;z-index:7;color:#565a75;}
.rt-pot{position:absolute;top:388px;left:50%;transform:translateX(-50%);z-index:8;display:flex;flex-direction:column;align-items:center;gap:8px;}
.rt-pot__label{display:flex;align-items:center;gap:8px;font-size:19px;color:#fff;letter-spacing:.6px;}
.rt-pot__row{display:flex;align-items:flex-end;gap:18px;}
.rt-pot__pill{display:flex;align-items:center;justify-content:center;padding:8px 28px;border:2px solid rgba(255,255,255,.5);border-radius:999px;background:rgba(255,255,255,.08);}
.rt-pot__amt{font-size:32px;font-weight:600;letter-spacing:-1px;line-height:1;color:#e6c877;}
.rt-chips{position:relative;height:46px;display:flex;align-items:flex-end;overflow:visible;}
.rt-stack{position:relative;filter:drop-shadow(0 5px 4px rgba(0,0,0,.5));}
.rt-disc{position:absolute;left:0;border-radius:50%;}
.rt-board{position:absolute;top:522px;left:50%;transform:translateX(-50%);display:flex;gap:12px;z-index:4;}
.rt-card{width:86px;height:121px;background:#fff;border-radius:12px;padding:11px 13px;position:relative;box-shadow:0 20px 36px rgba(0,0,0,.5),0 4px 8px rgba(0,0,0,.4);}
.rt-card--empty{background:none;border:1.5px dashed rgba(228,140,140,.28);box-shadow:none;display:grid;place-items:center;padding:0;}
.rt-card__tl{display:flex;align-items:flex-start;gap:1px;font-size:24px;font-weight:700;line-height:1;}
.rt-card__tl span{font-size:14px;}
.rt-card__br{position:absolute;bottom:11px;right:13px;font-size:31px;line-height:1;}
.rt-seat{position:absolute;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:9px;z-index:5;}
.rt-pill{padding:4px 13px;border-radius:999px;font-size:12px;font-weight:500;}
.rt-avatarwrap{position:relative;}
.rt-avatar{border-radius:50%;overflow:hidden;display:grid;place-items:center;}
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
.rt-seatmeta{display:flex;flex-direction:column;align-items:center;gap:5px;margin-top:2px;}
.rt-seatname{display:flex;align-items:center;gap:8px;font-size:17px;font-weight:600;letter-spacing:-.2px;}
.rt-dchip{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;border:1.5px solid #565a75;font-size:11px;font-weight:500;color:#b9bad0;}
.rt-seatstats{display:flex;align-items:center;gap:10px;}
.rt-chipcount{display:flex;align-items:center;gap:7px;font-size:18px;font-weight:600;color:#e2e2ee;}
.rt-betcount{display:flex;align-items:center;gap:6px;font-size:18px;font-weight:600;color:#fff;padding:5px 13px;background:rgba(255,255,255,.09);border-radius:999px;}
.rt-win{font-size:15px;font-weight:700;color:#3ddc97;}
.rt-hero-cards{position:absolute;bottom:94px;left:50%;transform:translateX(-50%);z-index:5;width:250px;height:176px;}
.rt-herocard{position:absolute;width:105px;height:147px;background:#fff;border-radius:15px;padding:14px 16px;box-shadow:0 26px 48px rgba(0,0,0,.6),0 8px 14px rgba(0,0,0,.4);}
.rt-herocard--l{left:44px;bottom:0;transform:rotate(-13deg);}
.rt-herocard--r{right:36px;bottom:6px;transform:rotate(5deg);}
.rt-herocard--back{background:repeating-linear-gradient(45deg,#2a2b40,#2a2b40 8px,#232438 8px,#232438 16px);}
.rt-herocard__tl{display:flex;align-items:flex-start;gap:2px;font-size:30px;font-weight:700;line-height:1;}
.rt-herocard__tl span{font-size:18px;}
.rt-herocard__br{position:absolute;bottom:14px;right:16px;font-size:39px;line-height:1;}
.rt-bank{position:absolute;left:806px;bottom:139px;z-index:6;}
.rt-bank__inner{position:relative;width:180px;height:81px;border-radius:12px;background:rgba(16,14,26,.5);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 10px 26px rgba(0,0,0,.45);border:2.5px solid rgba(61,220,151,.5);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;}
.rt-bank__label{display:flex;align-items:center;gap:5px;font-size:10px;color:#d6b25e;font-weight:600;letter-spacing:.3px;}
.rt-bank__amt{font-size:26px;font-weight:600;letter-spacing:-1px;line-height:.9;}
.rt-handread{position:absolute;left:404px;bottom:150px;z-index:6;display:flex;align-items:center;gap:10px;}
.rt-handread__label{font-size:17px;font-weight:500;color:#e2e2ee;white-space:nowrap;}
.rt-selfcam{position:absolute;left:34px;bottom:22px;width:214px;height:160px;border-radius:16px;overflow:hidden;background:#12131f;border:1px solid #24263a;box-shadow:0 18px 40px rgba(0,0,0,.45);z-index:5;}
.rt-selfcam__ph{width:100%;height:100%;display:grid;place-items:center;color:#565a75;font-size:13px;}
.rt-selfcam__tag{position:absolute;left:12px;top:12px;display:flex;align-items:center;gap:7px;padding:5px 11px;border-radius:999px;background:rgba(8,8,16,.62);backdrop-filter:blur(4px);font-size:12px;font-weight:600;pointer-events:none;}
.rt-dot{width:7px;height:7px;border-radius:50%;background:#3ddc97;box-shadow:0 0 8px #3ddc97;}
.rt-bottombar{position:absolute;bottom:0;left:0;right:0;height:82px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:0 40px;z-index:7;}
.rt-actions{display:flex;align-items:center;gap:44px;}
.rt-act{display:flex;align-items:center;gap:9px;font-size:19px;font-weight:500;background:none;border:none;cursor:pointer;font-family:inherit;padding:6px 4px;transition:transform .1s ease, filter .1s ease;}
.rt-act:hover{transform:translateY(-1px);filter:brightness(1.15);}
.rt-act:active{transform:translateY(0);}
.rt-act--fold{color:#e5484d;}
.rt-act--raise{color:#3ddc97;}
.rt-act--check{color:#c9cbe0;}
.rt-act sup{font-size:11px;opacity:.7;margin-left:1px;}
`;
