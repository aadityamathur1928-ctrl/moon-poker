'use client';

// ═══════════════════════════════════════════════════════════════════════════
// VideoRail — per-table LiveKit video/audio (PRD §4.3). A compact rail of
// participant tiles that overlays the poker table. Push-to-talk, mute self/all.
// Fetches a token from /api/livekit/token; if LiveKit isn't configured it shows
// an honest "AV offline" placeholder so the rest of the app still works.
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useState, useCallback } from 'react';
import {
  LiveKitRoom, useTracks, VideoTrack, TrackToggle, RoomAudioRenderer,
  useParticipants, ParticipantName, useLocalParticipant,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import { getIdentity } from '../../lib/identity';

export default function VideoRail({ roomId, enabled = true, audioOnly = false }) {
  const [conn, setConn] = useState(null); // { token, url } | { configured:false }
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!enabled || !roomId) return;
    const id = getIdentity();
    const qs = new URLSearchParams({ room: `moon-${roomId}`, identity: id.userId, name: id.name });
    fetch(`/api/livekit/token?${qs}`)
      .then((r) => r.json())
      .then((d) => { if (d.configured === false) setConn({ configured: false, reason: d.reason }); else setConn(d); })
      .catch((e) => setError(String(e)));
  }, [roomId, enabled]);

  if (!enabled) return null;

  if (conn && conn.configured === false) {
    return (
      <div className="video-rail video-rail--off">
        <div className="av-off">
          <div className="av-off__icon">📹</div>
          <div className="av-off__title">Video offline</div>
          <div className="av-off__hint">Add LiveKit keys to <code>.env.local</code> to enable live video/audio at the table.</div>
        </div>
      </div>
    );
  }

  if (error) return <div className="video-rail video-rail--off"><div className="av-off"><div className="av-off__title">AV error</div></div></div>;
  if (!conn) return <div className="video-rail video-rail--off"><div className="av-off pulse"><div className="av-off__title">Connecting AV…</div></div></div>;

  return (
    <LiveKitRoom
      token={conn.token}
      serverUrl={conn.url}
      connect
      audio
      video={!audioOnly}
      data-lk-theme="default"
      className="video-rail"
      onError={(e) => setError(String(e))}
    >
      <RoomAudioRenderer />
      <RailInner audioOnly={audioOnly} />
    </LiveKitRoom>
  );
}

function RailInner({ audioOnly }) {
  const tracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false }
  );
  const participants = useParticipants();
  const { localParticipant } = useLocalParticipant();
  const [pttHeld, setPttHeld] = useState(false);

  // Push-to-talk: hold Space to unmute mic.
  const setMic = useCallback((on) => {
    localParticipant?.setMicrophoneEnabled(on).catch(() => {});
  }, [localParticipant]);

  useEffect(() => {
    const down = (e) => { if (e.code === 'Space' && !e.repeat && !isTyping(e)) { e.preventDefault(); setPttHeld(true); setMic(true); } };
    const up = (e) => { if (e.code === 'Space' && !isTyping(e)) { setPttHeld(false); setMic(false); } };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [setMic]);

  return (
    <div className="video-rail__inner">
      <div className="video-rail__header">
        <span className="video-rail__count">🎥 {participants.length} live</span>
        {pttHeld && <span className="ptt-live">● MIC LIVE</span>}
      </div>
      <div className="video-rail__tiles">
        {tracks.map((t) => (
          <div key={`${t.participant.identity}-${t.source}`} className="vtile">
            {!audioOnly && t.publication?.track
              ? <VideoTrack trackRef={t} className="vtile__video" />
              : <div className="vtile__avatar">{(t.participant.name || t.participant.identity || '?').slice(0, 2).toUpperCase()}</div>}
            <div className="vtile__name"><ParticipantName participant={t.participant} /></div>
            {t.participant.isSpeaking && <div className="vtile__speaking" />}
          </div>
        ))}
      </div>
      <div className="video-rail__controls">
        <TrackToggle source={Track.Source.Microphone} className="av-btn" />
        {!audioOnly && <TrackToggle source={Track.Source.Camera} className="av-btn" />}
        <span className="av-ptt-hint">Hold <kbd>Space</kbd> to talk</span>
      </div>
    </div>
  );
}

function isTyping(e) {
  const el = e.target;
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
