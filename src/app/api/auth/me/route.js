// Session introspection. Returns the current user (from the httpOnly cookie) and
// the raw token so the client can authenticate its WebSocket handshake — the
// cookie itself is httpOnly and unreadable by JS, so the token is handed back
// here to the same-origin authenticated caller.
import { cookies } from 'next/headers';
import { verifySessionToken, SESSION_COOKIE } from '../../../../../server/session.js';
import { getUser, publicUser } from '../../../../../server/store.js';

export async function GET() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const claims = await verifySessionToken(token);
  if (!claims) return Response.json({ authenticated: false }, { status: 200 });

  const u = getUser(claims.sub, claims.name);
  return Response.json({ authenticated: true, user: publicUser(u), token });
}
