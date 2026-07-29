// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — standalone realtime game server (separate process on its own
// port). Most setups should use the integrated `npm run dev` (server/http.js)
// which serves the app + WS on ONE port; this exists for running the game
// server independently. Run with `npm run server`.
// ═══════════════════════════════════════════════════════════════════════════

import './env.js';
import { attachGameServer } from './gameServer.js';

attachGameServer({ port: Number(process.env.GAME_SERVER_PORT || 3006) });
