// LiveKit access-token route handler (PRD §4.3, §5 — LiveKit for AV).
// GET /api/livekit/token?room=<roomId>&identity=<userId>&name=<displayName>
// Returns a signed join token + the LiveKit ws URL. Without creds, returns a
// { configured:false } payload so the UI can show a graceful fallback.
import { AccessToken } from 'livekit-server-sdk';

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const room = searchParams.get('room');
  const identity = searchParams.get('identity');
  const name = searchParams.get('name') || identity;

  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const url = process.env.NEXT_PUBLIC_LIVEKIT_URL;

  if (!apiKey || !apiSecret || !url) {
    return Response.json({ configured: false, reason: 'LiveKit credentials not set' });
  }
  if (!room || !identity) {
    return Response.json({ error: 'room and identity are required' }, { status: 400 });
  }

  const at = new AccessToken(apiKey, apiSecret, { identity, name, ttl: '2h' });
  at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true });
  const token = await at.toJwt();

  return Response.json({ configured: true, token, url, room, identity });
}
