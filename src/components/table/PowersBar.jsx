'use client';

import { useState } from 'react';
import { POWER_META } from '../../domain/constants';

// Powers panel (PRD §4.5). Shows the powers allowed at this table. Blind Swap is
// only usable during the pre-peek window (server enforces). Target-picking for
// Force-Show / Blind-Swap card index.
export default function PowersBar({ game, youSeat, onUsePower }) {
  const allowed = game?.config?.powers?.allowed || [];
  const enabled = game?.config?.powers?.enabled;
  const [picking, setPicking] = useState(null); // power awaiting a target

  if (!enabled || allowed.length === 0) return null;

  const me = game?.players?.find((p) => p.seat === youSeat);
  const swapOpen = game?.swapWindow;
  const opponents = (game?.players || []).filter((p) => p.seat !== youSeat && !p.folded);

  const trigger = (type) => {
    if (type === 'forceShow') { setPicking('forceShow'); return; }
    if (type === 'blindSwap') { onUsePower('blindSwap', [0]); return; }
    onUsePower(type, []);
  };

  return (
    <div className="powers-bar">
      <div className="powers-bar__title">⚡ Powers</div>
      <div className="powers-bar__list">
        {allowed.map((type) => {
          const meta = POWER_META[type];
          const disabled = !me || (type === 'blindSwap' && !swapOpen);
          return (
            <button
              key={type}
              className={`power-chip ${disabled ? 'disabled' : ''}`}
              title={meta.desc}
              disabled={disabled}
              onClick={() => trigger(type)}
            >
              <span className="power-chip__icon">{meta.icon}</span>
              <span className="power-chip__label">{meta.label}</span>
              {type === 'blindSwap' && <span className="power-chip__hint">{swapOpen ? 'open' : 'closed'}</span>}
              {meta.vision && <span className="power-chip__vis">vision</span>}
            </button>
          );
        })}
      </div>

      {picking === 'forceShow' && (
        <div className="power-target">
          <span className="muted" style={{ fontSize: 12 }}>Force which opponent to show?</span>
          <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
            {opponents.map((o) => (
              <button key={o.seat} className="btn btn-ghost btn-sm" onClick={() => { onUsePower('forceShow', [o.seat]); setPicking(null); }}>
                {o.name}
              </button>
            ))}
            <button className="btn btn-ghost btn-sm" onClick={() => setPicking(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
