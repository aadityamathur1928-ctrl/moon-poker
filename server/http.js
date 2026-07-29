// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — integrated server: Next.js + the realtime game server on ONE
// port. The WebSocket attaches to Next's HTTP server at path /ws, so a single
// forwarded port (VS Code port forwarding / any tunnel) serves the whole app,
// including realtime play. Run via `npm run dev` or `npm start`.
// ═══════════════════════════════════════════════════════════════════════════

import './env.js';
import { createServer } from 'node:http';
import next from 'next';
import { attachGameServer } from './gameServer.js';

const port = Number(process.env.PORT || 3000);
const dev = process.env.NODE_ENV !== 'production';
const app = next({ dev });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = createServer((req, res) => handle(req, res));

  // Attach the authoritative game server to the same HTTP server (path /ws).
  attachGameServer({ server });

  server.listen(port, () => {
    console.log(`[moon-poker] app + realtime on http://localhost:${port} (ws at /ws)`);
    if (dev) console.log('[moon-poker] dev mode — single port, tunnel-friendly');
  });
}).catch((err) => {
  console.error('[moon-poker] failed to start:', err);
  process.exit(1);
});
