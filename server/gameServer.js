// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — authoritative realtime game server core (PRD §5, §7)
// Rooms, seats, spectators, matchmaking, bots, turn clocks, per-user redaction,
// the async grader hook, and JWT-verified WS handshakes.
//
// Two ways to run it:
//   attachGameServer({ server })  → shares an existing HTTP server on path /ws
//                                    (single-port; works through one tunnel)
//   attachGameServer({ port })    → standalone WebSocketServer on its own port
// ═══════════════════════════════════════════════════════════════════════════

import { WebSocketServer } from 'ws';
import { Room } from './rooms.js';
import { gradeHand } from './grader.js';
import { getUser, leaderboard } from './store.js';
import { verifySessionToken } from './session.js';
import { defaultRoomConfig, ratedConfigFromRuleset, RULESET_BY_ID } from '../src/domain/constants.js';

const WS_PATH = '/ws';

export function attachGameServer(opts = {}) {
  /** @type {Map<string, Room>} */
  const rooms = new Map();
  const matchQueue = [];

  function makeRoom(config, meta) {
    const room = new Room(config, meta);
    room.onGrade = gradeHand;
    room.onEmpty = (r) => {
      setTimeout(() => {
        if (r.humanCount() === 0 && r.source === 'player') { r.close(); rooms.delete(r.id); }
      }, 30000);
    };
    rooms.set(room.id, room);
    return room;
  }

  function seedTables() {
    makeRoom(ratedConfigFromRuleset('nlhe-standard', { botFill: { enabled: true, count: 3, difficulty: 'medium' } }),
      { name: 'Ranked · NLHE', source: 'server', hostId: 'server' });
    makeRoom(ratedConfigFromRuleset('godhand-holdem', { botFill: { enabled: true, count: 3, difficulty: 'hard' } }),
      { name: 'God-Hand Arena', source: 'server', hostId: 'server' });
    makeRoom(defaultRoomConfig({ powers: { enabled: true, allowed: ['godHand', 'peek', 'forceShow', 'timeSteal', 'blindSwap'] }, botFill: { enabled: true, count: 2, difficulty: 'easy' } }),
      { name: 'Casual Sandbox', source: 'server', hostId: 'server' });
  }
  seedTables();

  const lobbyList = () => [...rooms.values()]
    .filter((r) => r.state !== 'closed')
    .map((r) => r.publicMeta())
    .sort((a, b) => b.humans - a.humans || b.seatsTaken - a.seatsTaken);

  function tryMatch() {
    for (let i = 0; i < matchQueue.length; i++) {
      const q = matchQueue[i];
      let room = [...rooms.values()].find((r) =>
        r.source === 'matchmade' && r.config.rated === q.rated && r.config.format === q.format &&
        r.state !== 'closed' && r.openSeatIndex() !== -1);
      if (!room) {
        const config = q.rated
          ? ratedConfigFromRuleset(q.rulesetId || (q.format === 'wild' ? 'wild-jacks' : 'nlhe-standard'), { botFill: { enabled: true, count: 1, difficulty: 'medium' } })
          : defaultRoomConfig({ format: q.format, botFill: { enabled: true, count: 2, difficulty: 'medium' } });
        room = makeRoom(config, { name: q.rated ? `Ranked ${q.format.toUpperCase()}` : `Casual ${q.format.toUpperCase()}`, source: 'matchmade', hostId: 'server' });
      }
      room.addConnection(q.userId, q.name, q.ws);
      room.takeSeat(q.userId, q.name, undefined, room.config.buyIn.startingStack);
      q.ws._roomId = room.id;
      send(q.ws, { t: 'matchFound', roomId: room.id });
      room.broadcast('matchFound');
      matchQueue.splice(i, 1); i--;
    }
  }

  const send = (ws, obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const seatOf = (room, userId) => { const s = room.seats.find((x) => x.occupant && x.occupant.userId === userId); return s ? s.index : null; };

  // ── WebSocket server: shared HTTP upgrade, or standalone port ──────────────
  let wss;
  if (opts.server) {
    wss = new WebSocketServer({ noServer: true });
    opts.server.on('upgrade', (req, socket, head) => {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname !== WS_PATH) return; // let Next/HMR handle its own upgrades
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    });
  } else {
    const port = Number(opts.port || process.env.GAME_SERVER_PORT || 3006);
    wss = new WebSocketServer({ port });
    console.log(`[moon-poker] game server on ws://localhost:${port}${WS_PATH}`);
  }

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', (raw) => { let msg; try { msg = JSON.parse(raw.toString()); } catch { return; } handle(ws, msg); });
    ws.on('close', () => {
      const room = ws._roomId && rooms.get(ws._roomId);
      if (room && ws._userId) { room.removeConnection(ws._userId); room.broadcast(); }
      const qi = matchQueue.findIndex((q) => q.ws === ws);
      if (qi !== -1) matchQueue.splice(qi, 1);
    });
  });

  async function handle(ws, msg) {
    const { t } = msg;

    if (t === 'hello') {
      // Mark that a handshake is in progress *before* the async verify, so any
      // client messages that arrive in the gap aren't mistaken for impostors.
      ws._helloSeen = true;
      // Authenticate the socket from the signed session token (httpOnly cookie
      // value forwarded by the client). Reject impostors.
      const claims = await verifySessionToken(msg.token);
      if (!claims || (msg.userId && msg.userId !== claims.sub)) {
        send(ws, { t: 'unauthorized' });
        try { ws.close(); } catch {}
        return;
      }
      ws._userId = claims.sub;
      ws._name = claims.name || msg.name || claims.sub;
      getUser(ws._userId, ws._name);
      send(ws, { t: 'ready', userId: ws._userId, name: ws._name });
      send(ws, { t: 'lobby', rooms: lobbyList() });
      return;
    }

    // Every other message requires an authenticated socket.
    if (!ws._userId) {
      // If a hello is mid-flight (verify hasn't resolved yet), silently drop this
      // early message — the client resends after `ready`. Only truly unauthenticated
      // sockets (no hello ever) get rejected.
      if (!ws._helloSeen) send(ws, { t: 'unauthorized' });
      return;
    }

    if (t === 'lobby') { send(ws, { t: 'lobby', rooms: lobbyList() }); return; }
    if (t === 'leaderboard') { send(ws, { t: 'leaderboard', kind: msg.kind, format: msg.format, entries: leaderboard(msg.kind, msg.format) }); return; }

    if (t === 'createRoom') {
      let config;
      if (msg.rated && msg.rulesetId && RULESET_BY_ID[msg.rulesetId]) config = ratedConfigFromRuleset(msg.rulesetId, msg.config || {});
      else config = defaultRoomConfig(msg.config || {});
      const room = makeRoom(config, { name: msg.name || `${ws._name}'s Table`, source: 'player', hostId: ws._userId });
      // "Create & sit down" — seat the host immediately so they land at the table
      // already in a chair (no separate Take-seat step needed).
      room.takeSeat(ws._userId, ws._name, undefined, room.config.buyIn.startingStack);
      ws._roomId = room.id;
      room.addConnection(ws._userId, ws._name, ws);
      send(ws, { t: 'roomCreated', roomId: room.id });
      send(ws, { t: 'lobby', rooms: lobbyList() });
      return;
    }

    if (t === 'findMatch') {
      matchQueue.push({ userId: ws._userId, name: ws._name, rated: !!msg.rated, format: msg.format || 'nlhe', rulesetId: msg.rulesetId, prefs: msg.prefs, ws });
      send(ws, { t: 'matching' });
      tryMatch();
      return;
    }

    if (t === 'joinRoom') {
      const room = rooms.get(msg.roomId);
      if (!room) return send(ws, { t: 'error', error: 'room not found' });
      ws._roomId = room.id;
      room.addConnection(ws._userId, ws._name, ws);
      if (msg.spectate) room.spectate(ws._userId, ws._name, ws);
      room.broadcast();
      return;
    }

    const room = ws._roomId && rooms.get(ws._roomId);
    if (!room) return;

    if (t === 'takeSeat') {
      const res = room.takeSeat(ws._userId, ws._name, msg.seatIndex, msg.buyIn);
      if (!res.ok) send(ws, { t: 'error', error: res.error });
      room.broadcast();
    } else if (t === 'leaveSeat') { room.leaveSeat(ws._userId); room.broadcast(); }
    else if (t === 'sitOut') { const r = room.sitOut(ws._userId, msg.hands); if (!r.ok) send(ws, { t: 'error', error: r.error }); }
    else if (t === 'sitIn') { const r = room.sitIn(ws._userId); if (!r.ok) send(ws, { t: 'error', error: r.error }); }
    else if (t === 'rebuy') { const r = room.rebuy(ws._userId); if (!r.ok) send(ws, { t: 'error', error: r.error }); }
    else if (t === 'spectate') { room.spectate(ws._userId, ws._name, ws); room.broadcast(); }
    else if (t === 'action') { const seat = seatOf(room, ws._userId); if (seat != null) { const r = room.act(seat, msg.action, msg.amount || 0); if (!r.ok) send(ws, { t: 'error', error: r.error }); } }
    else if (t === 'usePower') { const seat = seatOf(room, ws._userId); if (seat != null) { const r = room.usePower(seat, msg.power, msg.targets || []); if (!r.ok) send(ws, { t: 'error', error: r.error }); else send(ws, { t: 'powerAck', info: r.info || { power: msg.power } }); } }
    else if (t === 'showCards') { const seat = seatOf(room, ws._userId); if (seat != null) { const r = room.showCards(seat); if (!r.ok) send(ws, { t: 'error', error: r.error }); } }
    else if (t === 'chat') { room.addChat(ws._userId, ws._name, msg.text, msg.scope || 'table'); }
    else if (t === 'addBot') { const idx = room.openSeatIndex(); if (idx !== -1) { room._seatBots(1, msg.difficulty || 'medium'); room.broadcast(); } }
    else if (t === 'leaveRoom') { room.removeConnection(ws._userId); ws._roomId = null; room.broadcast(); send(ws, { t: 'lobby', rooms: lobbyList() }); }
  }

  // Heartbeat to reap dead sockets.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) { ws.terminate(); continue; }
      ws.isAlive = false;
      try { ws.ping(); } catch {}
    }
  }, 30000);

  return { wss, rooms, stop: () => { clearInterval(heartbeat); wss.close(); } };
}

export { WS_PATH };
