// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — tiny JSON persistence for user profiles, ratings, leaderboards.
// A real deployment would use Postgres (PRD DB=PG); this keeps the demo honest
// and stateful across restarts without a DB dependency.
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { newRatingState } from '../src/domain/rating.js';
import { FORMATS, tierForRating } from '../src/domain/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '.data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');

function ensureDir() { if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true }); }

let users = {};
let lastMtime = 0;
function load() {
  ensureDir();
  try {
    users = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    try { lastMtime = fs.statSync(USERS_FILE).mtimeMs; } catch {}
  } catch { users = {}; }
}
// The store is imported by BOTH the custom game server and the Next.js runtime,
// which run as separate module instances with their own in-memory `users`. To
// keep them consistent, re-read from disk whenever the file has changed since we
// last touched it — so a write in one process is seen by a read in the other.
function reloadIfStale() {
  try {
    const m = fs.statSync(USERS_FILE).mtimeMs;
    if (m > lastMtime) load();
  } catch { /* file not created yet */ }
}
function save() {
  // Write synchronously and immediately so the *other* process's next read (which
  // checks mtime) picks it up right away — no debounce race across instances.
  ensureDir();
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
    lastMtime = fs.statSync(USERS_FILE).mtimeMs;
  } catch {}
}
load();

// ── Accounts (auth) ─────────────────────────────────────────────────────────
// Password hashing via scrypt (no external dep). Stored as "salt:hash" hex.
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(test, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const normEmail = (e) => (e || '').trim().toLowerCase();

export function findUserByEmail(email) {
  const e = normEmail(email);
  return Object.values(users).find((u) => u.email === e) || null;
}

/** Create a new account. Returns { ok, user } or { ok:false, error }. */
export function createAccount({ email, password, displayName }) {
  const e = normEmail(email);
  if (!e || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return { ok: false, error: 'Enter a valid email address.' };
  if (!password || password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
  if (findUserByEmail(e)) return { ok: false, error: 'An account with that email already exists.' };
  const id = `user_${crypto.randomBytes(6).toString('hex')}`;
  const u = getUser(id, displayName || e.split('@')[0]);
  u.email = e;
  u.passwordHash = hashPassword(password);
  save();
  return { ok: true, user: u };
}

/**
 * Find-or-create an account by Gmail address ("Continue with Google").
 * No password: the email itself is the identity, so the account is always
 * recoverable — losing the session cookie just means signing in with the same
 * Gmail again. If the email already belongs to an account (password or not),
 * that same account is returned so history/rating carry over.
 */
export function findOrCreateGoogleUser({ email, displayName }) {
  const e = normEmail(email);
  if (!e || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return { ok: false, error: 'Enter a valid email address.' };
  let u = findUserByEmail(e);
  if (!u) {
    const id = `user_${crypto.randomBytes(6).toString('hex')}`;
    const name = displayName || e.split('@')[0];
    u = getUser(id, name);
    u.email = e;
    u.google = true; // marks a passwordless Google/Gmail account
    save();
  } else if (displayName && (!u.displayName || u.displayName === u.username || u.displayName === u.id)) {
    // Fill in a nicer display name if the account never had one set.
    updateUser(u.id, (x) => { x.displayName = displayName; });
    u = getUser(u.id);
  }
  return { ok: true, user: u };
}

/** Verify credentials. Returns { ok, user } or { ok:false, error }. */
export function verifyLogin({ email, password }) {
  const u = findUserByEmail(email);
  if (!u || !u.passwordHash) return { ok: false, error: 'No account with that email.' };
  if (!verifyPassword(password, u.passwordHash)) return { ok: false, error: 'Incorrect password.' };
  return { ok: true, user: u };
}

/** Public-safe view of a user (never leaks the hash). */
export function publicUser(u) {
  if (!u) return null;
  const { passwordHash, ...rest } = u;
  return rest;
}

export function getUser(id, name) {
  reloadIfStale(); // pick up writes made by the other process instance
  if (!users[id]) {
    users[id] = {
      id, username: name || id, displayName: name || id,
      createdAt: Date.now(), coinBalance: 10000,
      xp: 0, level: 1, streak: 0,
      ratings: Object.fromEntries(FORMATS.map((f) => [f, newRatingState(1000)])),
      puzzleRating: newRatingState(1000),
      powers: { godHand: 3, blindSwap: 3, peek: 3, forceShow: 2, timeSteal: 2 },
      showPoints: 0,
      stats: {
        handsPlayed: 0, handsWon: 0, handsToShowdown: 0,
        avgDecisionQuality: 0, ratedHands: 0, casualHands: 0,
        puzzlesSolved: 0, biggestPot: 0, reviewsCompleted: 0,
        vsHumanHands: 0, vsBotHands: 0,
      },
      flags: { banned: false, collusionScore: 0, sandbagScore: 0, swapScore: 0 },
      ratingEvents: [], xpEvents: [], grades: [],
    };
    save();
  }
  return users[id];
}

export function updateUser(id, mutate) {
  const u = getUser(id);
  mutate(u);
  u.tier = tierForRating(u.ratings.nlhe?.rating || 1000).name;
  save();
  return u;
}

export function allUsers() { return Object.values(users); }

export function leaderboard(kind = 'rating', format = 'nlhe', limit = 25) {
  const list = allUsers().map((u) => {
    let value;
    if (kind === 'xp') value = u.xp;
    else if (kind === 'puzzle') value = u.puzzleRating?.rating || 1000;
    else value = u.ratings[format]?.rating || 1000;
    return { userId: u.id, name: u.displayName, value: Math.round(value), games: kind === 'xp' ? u.stats.handsPlayed : (kind === 'puzzle' ? u.stats.puzzlesSolved : u.ratings[format]?.games || 0), tier: tierForRating(u.ratings.nlhe?.rating || 1000) };
  });
  list.sort((a, b) => b.value - a.value);
  return list.slice(0, limit).map((e, i) => ({ ...e, rank: i + 1 }));
}
