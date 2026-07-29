'use client';

// Async grade settle (PRD §8.3, §7 xpSettled/ratingUpdated). When a hand you
// played is graded, this slides in with your XP + rating delta and the LLM's
// per-move reasoning — "you play, then XP/Rating settle a beat later."
import { useEffect, useState } from 'react';
import useSocket from '../../lib/socket';

export default function GradeToast() {
  const lastGraded = useSocket((s) => s.lastGraded);
  const clearGraded = useSocket((s) => s.clearGraded);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!lastGraded) return;
    setExpanded(false);
    const t = setTimeout(() => clearGraded(), 14000);
    return () => clearTimeout(t);
  }, [lastGraded, clearGraded]);

  if (!lastGraded) return null;
  const { xpSettled, ratingUpdated, grades, ending } = lastGraded;
  const ratingDelta = ratingUpdated ? ratingUpdated.after - ratingUpdated.before : 0;
  const moveSum = (ratingUpdated?.moveDeltas || []).reduce((a, m) => a + m.delta, 0);

  return (
    <div className="grade-toast" onClick={() => setExpanded((e) => !e)}>
      <div className="grade-toast__head">
        <span className="grade-toast__title">⚖️ Hand graded</span>
        <div className="grade-toast__nums">
          {xpSettled && <span className="grade-xp">+{xpSettled.amount} XP</span>}
          {ratingUpdated && ratingDelta !== 0 && (
            <span className={`grade-rating ${ratingDelta > 0 ? 'pos' : 'neg'}`}>
              {ratingDelta > 0 ? '▲' : '▼'} {Math.abs(ratingDelta)} · {ratingUpdated.after}
            </span>
          )}
          {ratingUpdated && ratingDelta === 0 && <span className="faint">casual · XP only</span>}
        </div>
      </div>
      {ending && <div className="grade-toast__ending">{ending}</div>}
      {expanded && (
        <div className="grade-toast__moves">
          {(ratingUpdated?.moveDeltas || grades || []).map((m, i) => (
            <div key={i} className="grade-move">
              <span className={`grade-move__delta ${m.delta > 0 ? 'pos' : m.delta < 0 ? 'neg' : 'faint'}`}>
                {m.delta > 0 ? '+' : ''}{m.delta}
              </span>
              <span className="grade-move__meta"><b>{m.street}</b> {m.action}</span>
              <span className="grade-move__why muted">{m.reasoning || m.explanation}</span>
            </div>
          ))}
          <div className="grade-move__foot faint">
            Layer 1 (moves): {moveSum > 0 ? '+' : ''}{moveSum} · Layer 2 (result): {ratingUpdated?.resultTerm > 0 ? '+' : ''}{ratingUpdated?.resultTerm ?? 0} · earned {Math.round((ratingUpdated?.earnedFactor ?? 0) * 100)}%
          </div>
        </div>
      )}
      <div className="grade-toast__hint faint">{expanded ? 'tap to collapse' : 'tap for the debrief'}</div>
    </div>
  );
}
