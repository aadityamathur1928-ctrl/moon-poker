// ═══════════════════════════════════════════════════════════════════════════
// Moon Poker — session tokens (auth). Signs/verifies a compact JWT with `jose`
// (already a dependency). The token rides in an httpOnly cookie; the WS server
// also verifies it on the `hello` handshake so sockets can't be spoofed.
// ═══════════════════════════════════════════════════════════════════════════

import { SignJWT, jwtVerify } from 'jose';

const COOKIE_NAME = 'moonpoker_session';
const ISSUER = 'moon-poker';
const TTL = '30d';

function secretKey() {
  const s = process.env.AUTH_SECRET || 'dev-only-insecure-secret-change-me';
  return new TextEncoder().encode(s);
}

export const SESSION_COOKIE = COOKIE_NAME;

export async function signSessionToken({ userId, name }) {
  return new SignJWT({ name })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(TTL)
    .sign(secretKey());
}

export async function verifySessionToken(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { issuer: ISSUER });
    return payload; // { sub, name, iat, exp, iss }
  } catch {
    return null;
  }
}

// Cookie options. Over HTTPS (e.g. a public dev-tunnel used to play with friends)
// the browser will only store the session cookie if it's `Secure`, and a
// cross-site tunnel context needs `SameSite=None; Secure` to send it back. On
// plain local http we keep `SameSite=Lax` + insecure so localhost still works.
// Pass `secure:true` (derived from the request being HTTPS) to opt into the
// tunnel-friendly variant.
export function cookieOptions(secure = false) {
  return {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  };
}

// Detect whether the incoming request reached us over HTTPS — directly, or via a
// proxy/tunnel that sets x-forwarded-proto. Used to pick secure cookie options.
export function isSecureRequest(request) {
  try {
    const xfProto = request.headers.get('x-forwarded-proto');
    if (xfProto) return xfProto.split(',')[0].trim() === 'https';
    return new URL(request.url).protocol === 'https:';
  } catch { return false; }
}
