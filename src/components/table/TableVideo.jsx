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
// differs across tabs) so each tab gets a unique LiveKit identity.
function tabToken() {
  if (typeof window === 'undefined') return '0';
  try {
    let t = sessionStorage.getItem('mp_tabtok');
    if (!t) { t = Math.floor(performance.now() * 1000).toString(36) + (window.name || ''); sessionStorage.setItem('mp_tabtok', t); }
    return t;
  } catch { return String(Math.floor(performance.now())); }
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
  // renders (avatars/initials) without waiting on video.
  if (!enabled || (conn && conn.configured === false)) {
    return <VideoCtx.Provider value={{ byUser: {}, live: false }}>{children}</VideoCtx.Provider>;
  }
  if (!conn) {
    return <VideoCtx.Provider value={{ byUser: {}, live: false }}>{children}</VideoCtx.Provider>;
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
      onConnected={() => console.log('[AV] LiveKit connected')}
      onDisconnected={(r) => console.warn('[AV] LiveKit disconnected:', r)}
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

  // We DON'T auto-enable the camera anymore. Auto-enabling before any user
  // gesture is exactly what browsers block ("getUserMedia requires a user
  // gesture / permission"), and when it fails silently the buttons look dead.
  // Now the very first click is the gesture that requests permission — reliable.

  // Turn a device on/off, actually requesting browser permission on enable and
  // surfacing any failure (permission denied, no device, in use) to the UI so
  // the button can show *why* nothing happened instead of failing silently.
  const setDevice = useCallback(async (kind, next) => {
    console.log(`[AV] setDevice(${kind}, ${next}) — connState=${connState} hasParticipant=${!!localParticipant}`);
    const label = kind === 'camera' ? 'Camera' : 'Mic';
    if (!localParticipant) { flash(`${label}: video still connecting…`); return; }
    flash(`${label} ${next ? 'on' : 'off'}…`, true);   // instant visible feedback
    setBusy(true); setAvError(null);
    try {
      // setCameraEnabled/setMicrophoneEnabled need a signaling round-trip. If the
      // connection is flapping, the promise can HANG with no error — which reads
      // as "the button does nothing". Race it against a timeout, and on timeout
      // fall back to muting/unmuting the local track DIRECTLY (no server needed).
      const call = kind === 'camera'
        ? localParticipant.setCameraEnabled(next)
        : localParticipant.setMicrophoneEnabled(next);
      const outcome = await Promise.race([
        Promise.resolve(call).then(() => 'ok'),
        new Promise((r) => setTimeout(() => r('timeout'), 3500)),
      ]);
      if (outcome === 'timeout') {
        const pubs = kind === 'camera'
          ? Array.from(localParticipant.videoTrackPublications?.values?.() || [])
          : Array.from(localParticipant.audioTrackPublications?.values?.() || []);
        const pub = pubs.find((p) => p.track);
        console.warn(`[AV] ${kind} toggle timed out — direct track fallback available=${!!pub}`);
        if (pub?.track) {
          if (next) await pub.track.unmute(); else await pub.track.mute();
          flash(`${label} ${next ? 'on' : 'off'} ✓`);
        } else {
          flash(`${label}: connection stalled — try again`);
        }
      } else {
        console.log(`[AV] setDevice(${kind}, ${next}) OK — cam=${localParticipant.isCameraEnabled} mic=${localParticipant.isMicrophoneEnabled}`);
        flash(`${label} ${next ? 'on' : 'off'} ✓`);
      }
    } catch (e) {
      const name = e?.name || '';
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
