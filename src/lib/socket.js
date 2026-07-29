// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — client realtime store (PRD §7). One WebSocket to the game server;
// a zustand store holds the redacted room snapshot, lobby list, chat, and the
// async xp/rating settle events. Auto-reconnects; survives route changes.
// ═══════════════════════════════════════════════════════════════════════════
'use client';

import { create } from 'zustand';
import useAuth from './auth';

// Derive the WS endpoint from the page's own origin so it works through any
// tunnel / port-forward (a single forwarded port serves app + realtime).
// An explicit NEXT_PUBLIC_GAME_WS_URL overrides (e.g. separate-process dev).
function resolveWsUrl() {
  if (process.env.NEXT_PUBLIC_GAME_WS_URL) return process.env.NEXT_PUBLIC_GAME_WS_URL;
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }
  return 'ws://localhost:3000/ws';
}

let ws = null;
let reconnectTimer = null;
let helloSent = false;
let authRetryPending = false;  // guards the one-shot session refresh on unauthorized
const pendingQueue = [];

const useSocket = create((set, get) => ({
  connected: false,
  identity: null,
  lobby: [],
  room: null,     // { id, name, state, config, seats, spectatorCount }
  game: null,     // redacted GameState
  deadlineAt: 0,
  turnSeconds: 30,
  chat: [],
  you: null,
  leaderboard: null,
  lastGraded: null,   // { xpSettled, ratingUpdated, grades, ending }
  powerAck: null,     // { power, message, peekedCard?, newHole?, targetSeat?, at } — last power feedback
  toast: null,
  notice: null,

  connect: () => {
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    const auth = useAuth.getState();
    // Need an authenticated session to connect; retry once it exists.
    if (!auth.user || !auth.token) { scheduleReconnect(get); return; }
    const identity = { userId: auth.user.id, name: auth.user.displayName };
    set({ identity });
    try {
      ws = new WebSocket(resolveWsUrl());
    } catch {
      scheduleReconnect(get);
      return;
    }
    ws.onopen = () => {
      set({ connected: true });
      // Send only the hello handshake here. The queued messages are flushed once
      // the server confirms auth with `ready` — sending them before `hello` has
      // been verified (it's async server-side) would race and get rejected.
      raw({ t: 'hello', userId: identity.userId, name: identity.name, token: auth.token });
    };
    ws.onclose = () => { set({ connected: false }); helloSent = false; scheduleReconnect(get); };
    ws.onerror = () => { try { ws.close(); } catch {} };
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      handle(msg, set, get);
    };
  },

  disconnect: () => { if (ws) { try { ws.close(); } catch {} ws = null; } },

  send: (obj) => {
    if (ws && ws.readyState === 1 && helloSent) raw(obj);
    else pendingQueue.push(obj);
  },

  refreshLobby: () => get().send({ t: 'lobby' }),
  createRoom: (payload) => get().send({ t: 'createRoom', ...payload }),
  findMatch: (payload) => get().send({ t: 'findMatch', ...payload }),
  joinRoom: (roomId, spectate = false) => get().send({ t: 'joinRoom', roomId, spectate }),
  leaveRoom: () => get().send({ t: 'leaveRoom' }),
  takeSeat: (seatIndex, buyIn) => get().send({ t: 'takeSeat', seatIndex, buyIn }),
  leaveSeat: () => get().send({ t: 'leaveSeat' }),
  sitOut: (hands = 1) => get().send({ t: 'sitOut', hands }),
  sitIn: () => get().send({ t: 'sitIn' }),
  rebuy: () => get().send({ t: 'rebuy' }),
  act: (action, amount = 0) => get().send({ t: 'action', action, amount }),
  usePower: (power, targets = []) => get().send({ t: 'usePower', power, targets }),
  showCards: () => get().send({ t: 'showCards' }),
  sendChat: (text, scope = 'table') => get().send({ t: 'chat', text, scope }),
  addBot: (difficulty) => get().send({ t: 'addBot', difficulty }),
  getLeaderboard: (kind, format) => get().send({ t: 'leaderboard', kind, format }),
  clearGraded: () => set({ lastGraded: null }),
  clearRoom: () => set({ room: null, game: null, chat: [] }),
}));

function raw(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }

function scheduleReconnect(get) {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => get().connect(), 1500);
}

function handle(msg, set, get) {
  switch (msg.t) {
    case 'ready':
      // Auth confirmed by the server → now it's safe to flush queued messages
      // (joinRoom / actions / chat that piled up before the handshake landed).
      helloSent = true;
      set({ you: msg.userId });
      while (pendingQueue.length) raw(pendingQueue.shift());
      break;
    case 'unauthorized':
      // The socket's token was missing/stale (e.g. after a reconnect). Try once
      // to refresh the session from /api/auth/me and reconnect silently; only
      // surface the "sign in again" toast if that refresh fails.
      helloSent = false;
      try { ws && ws.close(); } catch {}
      ws = null;
      if (!authRetryPending) {
        authRetryPending = true;
        useAuth.getState().refresh()
          .then((user) => {
            authRetryPending = false;
            if (user && useAuth.getState().token) { get().connect(); }
            else { set({ toast: 'Session expired — please sign in again.' }); }
          })
          .catch(() => { authRetryPending = false; set({ toast: 'Session expired — please sign in again.' }); });
      }
      break;
    case 'lobby': set({ lobby: msg.rooms }); break;
    case 'roomState':
      set({ room: msg.room, game: msg.game, deadlineAt: msg.deadlineAt, turnSeconds: msg.turnSeconds, chat: msg.chat || [], you: msg.you });
      if (msg.event === 'showdown') set({ notice: 'Showdown' });
      break;
    case 'chat':
      set((s) => ({ chat: [...s.chat, msg.msg].slice(-60) }));
      break;
    case 'graded':
      set({ lastGraded: { handId: msg.handId, xpSettled: msg.xpSettled, ratingUpdated: msg.ratingUpdated, grades: msg.grades, ending: msg.ending } });
      break;
    case 'powerAck':
      // Feedback for a power the local player just used (peeked card, toast, etc).
      set({ powerAck: { ...(msg.info || {}), at: Date.now() } });
      break;
    case 'roomCreated': set({ notice: `room:${msg.roomId}` }); if (get()._onRoomCreated) get()._onRoomCreated(msg.roomId); break;
    case 'matchFound': set({ notice: `match:${msg.roomId}` }); if (get()._onMatchFound) get()._onMatchFound(msg.roomId); break;
    case 'matching': set({ toast: 'Finding a match…' }); break;
    case 'leaderboard': set({ leaderboard: { kind: msg.kind, format: msg.format, entries: msg.entries } }); break;
    case 'error': set({ toast: msg.error }); setTimeout(() => set({ toast: null }), 2500); break;
    default: break;
  }
}

// Allow pages to register one-shot navigation callbacks.
export function onRoomCreated(cb) { useSocket.setState({ _onRoomCreated: cb }); }
export function onMatchFound(cb) { useSocket.setState({ _onMatchFound: cb }); }

export default useSocket;
