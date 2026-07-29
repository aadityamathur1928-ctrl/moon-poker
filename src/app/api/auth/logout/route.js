// Logout route. Clears the session cookie.
import { cookies } from 'next/headers';
import { SESSION_COOKIE } from '../../../../../server/session.js';

export async function POST() {
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
