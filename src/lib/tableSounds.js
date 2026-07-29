// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — table sound engine (Web Audio, no assets).
//
// Premium/realistic casino feel, fully synthesized so there's nothing to load
// and no license to worry about. One shared AudioContext, a global mute flag
// persisted to localStorage, and a small library of poker-authentic sounds:
//
//   hover  — soft UI tick
//   fold   — a card "muck": felt whoosh sliding away
//   check  — the table-knock every player knows (two knuckle raps)
//   call   — a couple of chips tossed in (light clink)
//   raise  — a rising chip STACK: layered clinks that climb with the amount
//   bet    — same family as raise
//   allin  — a fuller chip cascade + a low thud (the dramatic moment)
//   deal   — a card sliding onto the felt (used by the deal animation)
//   turn   — a gentle "it's on you" chime
//   win    — chips sliding to you + a warm shimmer
//
// Browsers only allow audio after a user gesture, so the context resumes lazily
// on the first sound and any failure is swallowed (the UI still works silently).
// ═══════════════════════════════════════════════════════════════════════════

let ctx = null;
let master = null;
let muted = false;

// Restore the saved mute preference (client only).
if (typeof window !== 'undefined') {
  try { muted = localStorage.getItem('mp_muted') === '1'; } catch {}
}

// ── Real audio-file samples (public/assets/sounds) ──────────────────────────
// Each event that has a recorded sound plays its file; the rest stay synthesized.
// Files are fetched + decoded once, cached as AudioBuffers, and played through
// the same master gain so the global mute still applies. If a file fails to load
// (offline, missing), callers fall back to the synthesized voice.
const SAMPLE_SRC = {
  slide:   '/assets/sounds/card-slide.wav',    // dealing a card onto the felt
  flip:    '/assets/sounds/card-flip.wav',     // revealing / flipping a card
  chips:   '/assets/sounds/poker-chips.mp3',   // betting / calling / raising
  win:     '/assets/sounds/win.mp3',           // winning a pot
  shuffle: '/assets/sounds/card-shuffle.mp3',  // new hand / shuffle
};
const sampleBuffers = {};   // key → AudioBuffer (once decoded)
const sampleLoading = {};   // key → Promise (in-flight decode)

function loadSample(key) {
  if (sampleBuffers[key]) return Promise.resolve(sampleBuffers[key]);
  if (sampleLoading[key]) return sampleLoading[key];
  const c = ac();
  if (!c) return Promise.resolve(null);
  sampleLoading[key] = fetch(SAMPLE_SRC[key])
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('fetch failed'))))
    .then((buf) => c.decodeAudioData(buf))
    .then((decoded) => { sampleBuffers[key] = decoded; return decoded; })
    .catch(() => null);
  return sampleLoading[key];
}

// Play a decoded sample immediately (if ready) or after a quick decode. `gain`
// scales volume; `rate` shifts pitch/speed a touch for variety. Returns true if
// a sample was (or will be) played, so callers can skip the synth fallback.
function playSample(key, { gain = 1, rate = 1 } = {}) {
  if (muted || !ac()) return false;
  const fire = (buf) => {
    if (!buf || muted) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(master);
    src.start(ctx.currentTime);
  };
  if (sampleBuffers[key]) { fire(sampleBuffers[key]); return true; }
  loadSample(key).then(fire);
  return true;
}

// Warm the sample cache (call once the table mounts, after a user gesture).
export function preloadTableSounds() {
  if (typeof window === 'undefined') return;
  Object.keys(SAMPLE_SRC).forEach(loadSample);
}

function ac() {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) {
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function isMuted() { return muted; }
export function setMuted(v) {
  muted = !!v;
  try { localStorage.setItem('mp_muted', muted ? '1' : '0'); } catch {}
}
export function toggleMuted() { setMuted(!muted); return muted; }

// ── low-level voices ───────────────────────────────────────────────────────

// A short filtered noise burst — the base of chip clinks and felt whooshes.
function noiseBurst(t, { dur = 0.12, type = 'bandpass', f0 = 1500, f1 = 700, q = 0.8, gain = 0.2, dest }) {
  const c = ctx;
  const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = c.createBufferSource(); src.buffer = buf;
  const filt = c.createBiquadFilter();
  filt.type = type; filt.frequency.setValueAtTime(f0, t);
  filt.frequency.exponentialRampToValueAtTime(Math.max(60, f1), t + dur);
  filt.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filt).connect(g).connect(dest || master);
  src.start(t); src.stop(t + dur);
}

// A pitched blip — for chimes, knocks, taps.
function tone(t, { type = 'sine', f0 = 440, f1 = f0, dur = 0.12, gain = 0.15, dest }) {
  const c = ctx;
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(dest || master);
  osc.start(t); osc.stop(t + dur + 0.02);
}

// A single chip "clink": a metallic tick (two close high partials) + a tiny body.
function chip(t, { pitch = 1, gain = 0.16 } = {}) {
  const base = 2400 * pitch;
  noiseBurst(t, { dur: 0.05, type: 'bandpass', f0: base, f1: base * 0.5, q: 6, gain: gain * 0.9 });
  tone(t, { type: 'triangle', f0: base * 0.8, f1: base * 0.5, dur: 0.05, gain: gain * 0.5 });
  tone(t + 0.002, { type: 'sine', f0: 180, f1: 120, dur: 0.06, gain: gain * 0.35 });
}

// ── public sounds ──────────────────────────────────────────────────────────

export function playHover() {
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  tone(t, { type: 'sine', f0: 1200, f1: 1600, dur: 0.03, gain: 0.05 });
}

export function playClick() {
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  tone(t, { type: 'triangle', f0: 700, f1: 900, dur: 0.05, gain: 0.09 });
}

// Slider tick — a short blip whose PITCH tracks the slider's position, so
// dragging up sounds like a rising scale and dragging down a falling one.
//   pos01     : the value's normalized position (0 = min, 1 = max)
//   dir       : +1 if the value went up, -1 if down, 0 = no change (skipped)
// The little upward/downward glide on each blip reinforces the direction, and
// we throttle rapid changes so a fast drag is a smooth run, not a buzzy mess.
let _lastTickAt = 0;
export function playTick(pos01, dir = 0) {
  if (muted || !ac() || dir === 0) return;
  const now = ctx.currentTime;
  if (now - _lastTickAt < 0.022) return;   // throttle: ~45 ticks/sec max
  _lastTickAt = now;
  const p = Math.max(0, Math.min(1, pos01));
  // Map position → pitch across a ~1.5 octave range (440–1245 Hz).
  const base = 440 * Math.pow(2, p * 1.5);
  const glide = dir > 0 ? 1.08 : 0.92;     // up/down slide per blip reinforces direction
  // Two layered voices so the tick is clearly audible: a bright triangle "click"
  // plus a soft sine body underneath. Louder than a hover so a drag actually reads.
  tone(now, { type: 'triangle', f0: base, f1: base * glide, dur: 0.05, gain: 0.18 });
  tone(now, { type: 'sine', f0: base * 0.5, f1: base * 0.5 * glide, dur: 0.055, gain: 0.09 });
}

// Card muck — felt whoosh sliding away (a soft down-swish).
export function playFold() {
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  noiseBurst(t, { dur: 0.22, type: 'lowpass', f0: 1400, f1: 350, q: 0.7, gain: 0.16 });
  tone(t + 0.04, { type: 'sine', f0: 240, f1: 120, dur: 0.16, gain: 0.06 });
}

// Check — the classic table knock (two knuckle raps on wood).
export function playCheck() {
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  const knock = (tt) => {
    noiseBurst(tt, { dur: 0.045, type: 'lowpass', f0: 900, f1: 200, q: 0.9, gain: 0.22 });
    tone(tt, { type: 'sine', f0: 160, f1: 90, dur: 0.06, gain: 0.14 });
  };
  knock(t); knock(t + 0.14);
}

// Call — chips tossed in (PokerChips.mp3, quieter for a small commit).
export function playCall() {
  if (playSample('chips', { gain: 0.6 })) return;
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  chip(t, { pitch: 1.0, gain: 0.16 });
  chip(t + 0.06, { pitch: 1.08, gain: 0.13 });
}

// Raise / Bet — chips into the pot (PokerChips.mp3). Bigger raises play a touch
// louder/fuller. `intensity` is 0..1 (fraction of the way to all-in / a big bet).
export function playRaise(intensity = 0.4) {
  const clamped = Math.min(1, Math.max(0, intensity));
  if (playSample('chips', { gain: 0.75 + clamped * 0.35 })) return;
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  const n = Math.round(4 + clamped * 6); // 4–10 chips
  for (let i = 0; i < n; i++) {
    const p = i / Math.max(1, n - 1);
    chip(t + i * 0.045, { pitch: 1 + p * 0.5, gain: 0.15 - p * 0.03 }); // climbs in pitch
  }
  // a soft settle at the end
  tone(t + n * 0.045, { type: 'sine', f0: 200, f1: 130, dur: 0.12, gain: 0.07 });
}
export const playBet = playRaise;

// All-in — a fuller chip cascade + a low thud for weight.
export function playAllIn() {
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  const n = 14;
  for (let i = 0; i < n; i++) {
    const p = i / (n - 1);
    chip(t + i * 0.03 + Math.random() * 0.01, { pitch: 1 + p * 0.7, gain: 0.16 - p * 0.02 });
  }
  tone(t + 0.02, { type: 'sine', f0: 90, f1: 55, dur: 0.4, gain: 0.18 });   // low thud
  noiseBurst(t + n * 0.03, { dur: 0.18, type: 'lowpass', f0: 800, f1: 200, q: 0.6, gain: 0.1 });
}

// Card sliding onto the felt (deal animation) — CardSlide.wav. `quick` plays a
// shorter/brighter version (higher playback rate) so rapidly-dealt flop cards
// sound crisp and rhythmic instead of three full slides muddying together.
export function playDeal({ quick = false } = {}) {
  if (playSample('slide', { gain: quick ? 0.8 : 0.9, rate: quick ? 1.35 : 1 })) return;
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  const d = quick ? 0.1 : 0.16;
  noiseBurst(t, { dur: d, type: 'bandpass', f0: 1900, f1: 650, q: 0.8, gain: 0.2 });
  tone(t + 0.04, { type: 'triangle', f0: 220, f1: 120, dur: quick ? 0.06 : 0.09, gain: 0.08 });
}

// Card flip / reveal (turn, river, showdown) — CardFlip.wav.
export function playFlip() {
  if (playSample('flip', { gain: 0.95 })) return;
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  noiseBurst(t, { dur: 0.1, type: 'bandpass', f0: 2200, f1: 900, q: 1.2, gain: 0.18 });
}

// New hand / shuffle — Cardshuffle.mp3.
export function playShuffle() {
  if (playSample('shuffle', { gain: 0.7 })) return;
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  for (let i = 0; i < 6; i++) noiseBurst(t + i * 0.05, { dur: 0.06, type: 'bandpass', f0: 1600, f1: 700, q: 1, gain: 0.1 });
}

// Your turn — a gentle two-note "it's on you" chime.
export function playTurn() {
  if (muted || !ac()) return;
  const t = ctx.currentTime;
  tone(t, { type: 'sine', f0: 660, dur: 0.16, gain: 0.10 });
  tone(t + 0.11, { type: 'sine', f0: 990, dur: 0.22, gain: 0.10 });
}

// Win — a proper layered VICTORY fanfare, fully synthesized (the old win.mp3
// sample used to short-circuit this, which is why tweaks were never heard).
// Structure: ① low felt thump ② cascading chip rake ③ rising triumphant
// arpeggio ④ big sustained major chord ⑤ high sparkle tail.
// `vol` scales the whole thing (opponent wins a touch softer than yours).
export function playWin(vol = 1) {
  if (muted || !ac()) return;
  const t = ctx.currentTime;

  // ① low thump — the pot landing
  tone(t, { type: 'sine', f0: 150, f1: 55, dur: 0.4, gain: 0.4 * vol });

  // ② chip cascade raking toward the winner
  for (let i = 0; i < 14; i++) chip(t + 0.05 + i * 0.035, { pitch: 0.9 + i * 0.03, gain: 0.12 * vol });

  // ③ rising arpeggio C5→E5→G5→C6 (bright, triumphant)
  const run = [523.25, 659.25, 783.99, 1046.5];
  run.forEach((f, i) => {
    tone(t + 0.1 + i * 0.115, { type: 'triangle', f0: f, dur: 0.32, gain: 0.16 * vol });
    tone(t + 0.1 + i * 0.115, { type: 'sine', f0: f * 2, dur: 0.22, gain: 0.05 * vol });
  });

  // ④ big C-major chord that swells and rings out
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f) => {
    tone(t + 0.6, { type: 'sine', f0: f, dur: 1.15, gain: 0.09 * vol });
    tone(t + 0.6, { type: 'triangle', f0: f / 2, dur: 0.95, gain: 0.05 * vol });
  });

  // ⑤ sparkle tail — little high glints while the chord rings
  for (let i = 0; i < 7; i++) {
    tone(t + 0.72 + i * 0.09, { type: 'sine', f0: 2093 + (i % 3) * 261, dur: 0.16, gain: 0.045 * vol });
  }
}
