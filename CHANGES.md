# Moon Poker — Bug-Fix Changelog

A full audit of the codebase surfaced a set of correctness bugs across the game
server, engine, and client. This document records every fix made in this pass,
grouped by severity, with the file(s) touched and a plain-English explanation of
what was wrong and how it was fixed.

---

## 🔴 Critical (would break gameplay)

### 1. All-in run-out could permanently hang the table (and lose the pot)
**Files:** `server/rooms.js`, `src/domain/engine.js`

**Problem:** When everyone went all-in, the server dealt the remaining community
cards on a timer — but that timer reused the *same* slot (`betweenHandTimer`) as
the "next hand" timer. If anything cleared that slot mid-run-out, the card deal
was cancelled and the hand froze forever: no more cards, no winner, and the
committed chips were never awarded. There was no recovery path.

**Fix:**
- Added a **dedicated `runoutTimer`** so nothing else can ever cancel a
  mid-flight run-out.
- Added a **watchdog** inside `_runOutBoard`: if a step ever fails to advance the
  board or throws, it force-settles instead of hanging.
- Added `engine.forceSettle()` — an escape hatch that deals any missing board
  cards and settles immediately, so a hand can never end with chips stuck and no
  winner.
- `runoutTimer` is now cleared in `_endHand()` and `close()`.

### 2. Re-buy amount could exceed the table's max buy-in (chip integrity)
**Files:** `server/rooms.js`, `src/domain/constants.js`

**Problem:** Human re-buys granted a hardcoded 10,000 chips, bots refilled to only
1,500, and the table config said the max buy-in was 3,000 — three different
numbers, and the human re-buy blew past the stated maximum.

**Fix:**
- Introduced a single `_rebuyStack()` helper used by **both** human re-buys and
  bot auto-re-buys, so they're always consistent.
- It reads the configured re-buy `amount`, clamps it to the table's `buyIn.max`,
  and floors it at the starting stack — so no one can ever exceed the table's
  stated limits.
- Updated `defaultRoomConfig` so `buyIn.max` and `rebuy.amount` are coherent
  (`amount: 10000`, `max: 10000`).

---

## 🟠 Real bugs (flaky / broken behaviour)

### 3. Mic / camera toggle buttons unreliable ("nothing happens")
**Files:** `src/components/table/TableVideo.jsx`

**Problem (two root causes):**
- The toggle raced the LiveKit call against a 3.5s timeout; if the timeout won,
  it flipped the track directly — but the *original* call was still pending and
  would later flip it **back**, so the button appeared to do nothing or bounce.
- The bigger cause: two browser tabs of the same user got the **same LiveKit
  identity**, so LiveKit kept kicking one and reconnecting the other in a loop —
  which broke publishing new tracks (the mic).

**Fix:**
- Removed the racing timeout. The toggle now awaits the LiveKit call fully, with
  a clean fallback to mute/unmute the local track directly *only* on a real error
  (not a dangling promise).
- **Per-tab identity is now truly unique** — uses `crypto.randomUUID()` instead
  of `performance.now()` (which could collide between tabs opened at the same
  instant). Two tabs can no longer share an identity, so no reconnect loop.

### 4. `disconnect()` re-armed itself → zombie connections
**Files:** `src/lib/socket.js`

**Problem:** Calling `disconnect()` closed the socket, which triggered `onclose`,
which *scheduled a reconnect* — so a deliberate teardown reopened the connection.
Overlapping reconnect attempts could also create untracked zombie sockets.

**Fix:**
- Added an `intentionalClose` flag so a deliberate `disconnect()` truly stops all
  reconnection.
- Detach the socket's handlers on teardown so its `onclose` can't re-arm.
- Every socket handler is now guarded by `sock === ws`, so a superseded socket's
  late events can't mutate shared state or arm competing reconnects.
- The `unauthorized` path no longer races two reconnect attempts.

### 5. Silent errors (grading / profile writes swallowed)
**Files:** `server/rooms.js`

**Problem:** Async grading errors became unhandled promise rejections and
vanished with zero logging, so hand results/grades could silently disappear.

**Fix:** Added a `.catch` that logs grading failures instead of losing them.

---

## 🟡 Minor bugs & cleanup

### 6. Dealer button jumped to seat 0 when a player left
**File:** `src/domain/engine.js`

`_nextOccupied` used `indexOf(fromSeat)`, which returned `-1` when the previous
button-holder had left — making the button jump to the lowest seat instead of
advancing from its logical position. Rewritten to advance from the previous
button's numeric position even when that seat is gone (fair blind rotation).

### 7. Time-Steal shortened the *displayed* clock but not the *real* one
**File:** `server/rooms.js`

The power changed `deadlineAt` (what the UI shows) but not the actual auto-fold
timer, so the clock lied. `_scheduleTurn` now takes an override duration, and
Time-Steal reschedules the real timer to match the shown deadline.

### 8. Deal-animation timers could fire after unmount (leak)
**File:** `src/components/table/RedTable.jsx`

Timers created *inside* running timeouts escaped cleanup, risking setState on an
unmounted component. Added a `cancelled` guard + a real cleanup that clears every
tracked timer on re-run/unmount.

### 9. Countdown interval recreated every turn (churn)
**File:** `src/components/table/RedTable.jsx`

The 250ms countdown interval was torn down and recreated on every new turn
deadline. Replaced with one persistent interval that only ticks while a deadline
is active.

### 10. Leftover debug logging
**Files:** `src/components/table/TableVideo.jsx`, `src/components/table/RedTable.jsx`

Removed all 5 leftover `console.log("[AV] …")` / "MIC BUTTON clicked" debug
statements from the camera/mic troubleshooting. Only real `console.error` /
`console.warn` for genuine failures remain.

### 11. Status-flash timer leak + inconsistent `local` value
**File:** `src/components/table/TableVideo.jsx`

- Added unmount cleanup for the on-tile status ("Mic on ✓") timer so it never
  fires setState after unmount.
- The not-connected/not-configured providers now include `local: null` explicitly
  (was `undefined`), so consumers doing `localAV === null` behave consistently.

---

## Files touched

| File | What changed |
|------|--------------|
| `server/rooms.js` | Dedicated run-out timer + watchdog, `_rebuyStack()`, grade-error logging, Time-Steal reschedule, timer cleanup |
| `src/domain/engine.js` | `forceSettle()`, `runoutStep` fix, dealer-button rotation fix |
| `src/domain/constants.js` | Coherent buy-in / re-buy config |
| `src/lib/socket.js` | Reconnect/disconnect hardening, no zombie sockets |
| `src/components/table/TableVideo.jsx` | Toggle fix, unique per-tab identity, timer cleanup, `local: null`, debug logs removed |
| `src/components/table/RedTable.jsx` | Deal-timer leak fix, stable countdown interval, debug log removed |

---

## Environment note (not a code bug)

The dev server takes ~30s to first-compile on each restart because the machine's
**disk is ~92% full**. Freeing ~20 GB makes `npm run dev` start and compile
quickly. Nothing in the code can fix this — it's disk pressure on the host.
