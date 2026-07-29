// Sign-up route. Creates an account, sets the session cookie, returns the user.
import { cookies } from 'next/headers';
import { createAccount, publicUser } from '../../../../../server/store.js';
import { signSessionToken, SESSION_COOKIE, cookieOptions, isSecureRequest } from '../../../../../server/session.js';

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'Bad request.' }, { status: 400 }); }
  const { email, password, displayName } = body;

  const res = createAccount({ email, password, displayName });
  if (!res.ok) return Response.json({ error: res.error }, { status: 400 });

  const token = await signSessionToken({ userId: res.user.id, name: res.user.displayName });
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(isSecureRequest(request)));

  return Response.json({ ok: true, user: publicUser(res.user), token });
}
