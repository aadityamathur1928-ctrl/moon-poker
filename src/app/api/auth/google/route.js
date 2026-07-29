// "Continue with Google" — signs in by Gmail address. First use for an email
// creates a passwordless account keyed to it; later uses reuse the same account,
// so a lost session cookie never locks anyone out (the Gmail is the identity).
import { cookies } from 'next/headers';
import { findOrCreateGoogleUser, publicUser } from '../../../../../server/store.js';
import { signSessionToken, SESSION_COOKIE, cookieOptions, isSecureRequest } from '../../../../../server/session.js';

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'Bad request.' }, { status: 400 }); }
  const { email, displayName } = body;

  const res = findOrCreateGoogleUser({ email, displayName });
  if (!res.ok) return Response.json({ error: res.error }, { status: 400 });

  const token = await signSessionToken({ userId: res.user.id, name: res.user.displayName });
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions(isSecureRequest(request)));

  return Response.json({ ok: true, user: publicUser(res.user), token });
}
