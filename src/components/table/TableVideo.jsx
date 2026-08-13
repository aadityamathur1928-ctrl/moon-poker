'use client';

// ═══════════════════════════════════════════════════════════════════════════
// TableVideo — a single LiveKit connection for the whole table that exposes a
// { userId → camera trackRef } map via context, so each seat ring can render
// that player's live video (and the hero its self-cam). Participant identity is
// the app userId (set in the token request), which matches seat.occupant.userId.
// If LiveKit isn't configured, the provider still renders children with an empty
// map, so the table degrades gracefully to avatar/initials.
// ═══════════════════════════════════════════════════════════════════════════

import { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LiveKitRoom, useTracks, RoomAudioRenderer, VideoTrack, useLocalParticipant,
  useConnectionState,
} from '@livekit/components-react';
import { Track, ConnectionState } from 'livekit-client';
import { getIdentity } from '../../lib/identity';

// `local` holds the hero's own camera/mic state + toggles (null when no LiveKit).
const VideoCtx = createContext({ byUser: {}, live: false, local: null });

// A stable-per-TAB token (survives reloads within the tab via sessionStorage, but
// is UNIQUE across tabs) so each tab gets a distinct LiveKit identity and tabs
// never kick each other with DUPLICATE_IDENTITY. Uses crypto UUID so two tabs
// opened at the same instant can't collide (the old performance.now() could).
function tabToken() {
  if (typeof window === 'undefined') return '0';
  try {
    let t = sessionStorage.getItem('mp_tabtok');
    if (!t) {
      t = (crypto?.randomUUID?.() || (crypto?.getRandomValues?.(new Uint32Array(2)) || []).join('-') || String(performance.now())).slice(0, 12);
      sessionStorage.setItem('mp_tabtok', t);
    }
    return t;
  } catch {
    // sessionStorage blocked (rare) → a fresh random token; still unique per load.
    try { return (crypto?.randomUUID?.() || '').slice(0, 12) || 't' + performance.now(); }
    catch { return 't' + performance.now(); }
  }
}
// Strip the per-tab suffix so seat matching still keys on the app userId.
function identityToUserId(identity) {
  return identity ? String(identity).split('#')[0] : identity;
}

export function useSeatVideo(userId) {
  const { byUser } = useContext(VideoCtx);
  return userId ? byUser[userId] || null : null;
}

export function useTableVideoLive() {
  return useContext(VideoCtx).live;
}

// Camera/mic controls for the local player. Returns null if video isn't live.
export function useLocalAV() {
  return useContext(VideoCtx).local;
}

// Renders a seat/hero video tile for a given userId, or null if no live track.
export function SeatVideo({ userId, className }) {
  const trackRef = useSeatVideo(userId);
  if (!trackRef || !trackRef.publication?.track) return null;
  return <VideoTrack trackRef={trackRef} className={className} />;
}

export default function TableVideoProvider({ roomId, enabled = true, audioOnly = false, children }) {
  const [conn, setConn] = useState(null); // { token, url } | { configured:false } | null

  useEffect(() => {
    let alive = true;
    if (!enabled || !roomId) {
      // Defer the state set out of the synchronous effect body.
      queueMicrotask(() => { if (alive) setConn({ configured: false }); });
      return () => { alive = false; };
    }
    const id = getIdentity();
    // LiveKit rejects a duplicate identity by KICKING the older session (disconnect
    // reason 1 = DUPLICATE_IDENTITY) — so two tabs of the same user fight forever,
    // reconnecting every few seconds, which breaks publishing new tracks (the mic).
    // Give each TAB a unique LiveKit identity ("<userId>#<tabToken>") so tabs never
    // kick each other; seat matching strips the suffix (see identityToUserId).
    const qs = new URLSearchParams({ room: `moon-${roomId}`, identity: `${id.userId}#${tabToken()}`, name: id.name });
    fetch(`/api/livekit/token?${qs}`)
      .then((r) => r.json())
      .then((d) => { if (alive) setConn(d.configured === false ? { configured: false } : d); })
      .catch(() => { if (alive) setConn({ configured: false }); });
    return () => { alive = false; };
  }, [roomId, enabled]);

  // Not configured / not connected yet → provide an empty map so the table still
  // renders (avatars/initials) without waiting on video. Include `local: null`
  // explicitly so consumers doing `localAV === null` behave consistently.
  if (!enabled || (conn && conn.configured === false)) {
    return <VideoCtx.Provider value={{ byUser: {}, live: false, local: null }}>{children}</VideoCtx.Provider>;
  }
  if (!conn) {
    return <VideoCtx.Provider value={{ byUser: {}, live: false, local: null }}>{children}</VideoCtx.Provider>;
  }

  return (
    <LiveKitRoom
      token={conn.token}
      serverUrl={conn.url}
      connect
      // NB: do NOT hardcode audio/video here — if they're forced on the room,
      // LiveKit re-asserts them and fights the manual mic/cam toggles. We enable
      // them once after connect (see TrackBridge) so the toggles stay authoritative.
      onError={(e) => console.error('[AV] LiveKitRoom error:', e?.message || e)}
      data-lk-theme="default"
      style={{ display: 'contents' }}   // don't disturb table layout
    >
      <RoomAudioRenderer />
      <TrackBridge audioOnly={audioOnly}>{children}</TrackBridge>
    </LiveKitRoom>
  );
}

// Inside the LiveKitRoom context: collect camera tracks and index them by the
// participant identity (== userId), and expose the local player's camera/mic
// enabled state + toggles — then provide it all to the table.
function TrackBridge({ audioOnly, children }) {
  const tracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: false }],
    { onlySubscribed: false }
  );
  const { localParticipant, isCameraEnabled, isMicrophoneEnabled } = useLocalParticipant();
  const connState = useConnectionState();
  const connected = connState === ConnectionState.Connected;
  const [avError, setAvError] = useState(null); // { device:'camera'|'mic', message } | null
  const [busy, setBusy] = useState(false);
  // Transient on-screen status shown on the cam tile for EVERY toggle click —
  // "Mic on…", "Mic on ✓", or the exact failure — so a click is never invisible.
  const [avStatus, setAvStatus] = useState(null);
  const statusTimer = useRef(null);
  const flash = useCallback((text, sticky = false) => {
    setAvStatus(text);
    clearTimeout(statusTimer.current);
    if (!sticky) statusTimer.current = setTimeout(() => setAvStatus(null), 2600);
  }, []);
  // Clear the pending status timer on unmount so it never fires setState on an
  // unmounted component (happens if you leave the table right after a toggle).
  useEffect(() => () => clearTimeout(statusTimer.current), []);

  // We DON'T auto-enable the camera anymore. Auto-enabling before any user
  // gesture is exactly what browsers block ("getUserMedia requires a user
  // gesture / permission"), and when it fails silently the buttons look dead.
  // Now the very first click is the gesture that requests permission — reliable.

  // Turn a device on/off, actually requesting browser permission on enable and
  // surfacing any failure (permission denied, no device, in use) to the UI so
  // the button can show *why* nothing happened instead of failing silently.
  const setDevice = useCallback(async (kind, next) => {
    const label = kind === 'camera' ? 'Camera' : 'Mic';
    if (!localParticipant) { flash(`${label}: video still connecting…`); return; }
    flash(`${label} ${next ? 'on' : 'off'}…`, true);   // instant visible feedback
    setBusy(true); setAvError(null);
    try {
      // Ask LiveKit to enable/disable the device. This publishes/unpublishes the
      // track and syncs it to the room. We await it fully (no racing timeout that
      // could later flip the state back — the old bug where the button appeared to
      // do nothing / bounce). If the publish is momentarily slow the button just
      // shows "…"; the connection is kept stable by the per-tab identity below.
      if (kind === 'camera') await localParticipant.setCameraEnabled(next);
      else await localParticipant.setMicrophoneEnabled(next);
      flash(`${label} ${next ? 'on' : 'off'} ✓`);
    } catch (e) {
      const name = e?.name || '';
      // Fallback: if the publish path errored but a local track already exists,
      // mute/unmute it directly so the button still does *something* useful.
      try {
        const pubs = kind === 'camera'
          ? Array.from(localParticipant.videoTrackPublications?.values?.() || [])
          : Array.from(localParticipant.audioTrackPublications?.values?.() || []);
        const track = pubs.find((p) => p.track)?.track;
        if (track && !/NotAllowed|NotFound|NotReadable|permission|denied/i.test(name + (e?.message || ''))) {
          if (next) await track.unmute(); else await track.mute();
          flash(`${label} ${next ? 'on' : 'off'} ✓`);
          return;
        }
      } catch {}
      const friendly =
        name === 'NotAllowedError' || /permission|denied/i.test(e?.message || '')
          ? `${label} blocked by the browser — click the 🔒/🎥 icon in the address bar and allow it.`
          : name === 'NotFoundError'
            ? `No ${label.toLowerCase()} found on this device.`
            : name === 'NotReadableError'
              ? `${label} is in use by another app.`
              : (e?.message || `Could not turn ${label.toLowerCase()} ${next ? 'on' : 'off'}.`);
      console.error(`[AV] ${kind} toggle failed:`, name, e?.message || e);
      flash(`${label}: ${name || 'failed'}`);
      setAvError({ device: kind, message: friendly });
    } finally {
      setBusy(false);
    }
  }, [localParticipant, connState, flash]);

  // Use the REACTIVE enabled-state from useLocalParticipant (not the raw
  // participant property, which can read stale/undefined), so the toggle always
  // flips to the correct next value.
  const toggleCam = useCallback(() => setDevice('camera', !isCameraEnabled), [setDevice, isCameraEnabled]);
  const toggleMic = useCallback(() => setDevice('microphone', !isMicrophoneEnabled), [setDevice, isMicrophoneEnabled]);

  const value = useMemo(() => {
    const byUser = {};
    if (!audioOnly) {
      for (const t of tracks) {
        const uid = identityToUserId(t.participant?.identity);   // drop per-tab suffix
        if (uid) byUser[uid] = t;
      }
    }
    const local = {
      camOn: !!isCameraEnabled,
      micOn: !!isMicrophoneEnabled,
      canCam: !audioOnly,
      connected,
      busy,
      status: avStatus,           // transient "Mic on ✓" / failure text for the tile
      error: avError,
      clearError: () => setAvError(null),
      toggleCam,
      toggleMic,
    };
    return { byUser, live: true, local };
  }, [tracks, audioOnly, isCameraEnabled, isMicrophoneEnabled, connected, busy, avStatus, avError, toggleCam, toggleMic]);

  return <VideoCtx.Provider value={value}>{children}</VideoCtx.Provider>;
}
