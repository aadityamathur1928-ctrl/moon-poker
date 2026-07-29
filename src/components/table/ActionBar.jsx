'use client';

import { useMemo, useState } from 'react';

// Betting action bar (PRD §3.2). Enabled only on your turn. Enforces min-raise
// client-side (server is authoritative); slider + pot-fraction quick buttons.
export default function ActionBar({ game, youSeat, onAct }) {
  const me = useMemo(() => game?.players?.find((p) => p.seat === youSeat), [game, youSeat]);
  const isMyTurn = game?.toActSeat === youSeat && game?.street !== 'showdown';

  const toCall = me ? Math.max(0, (game.currentBet || 0) - (me.bet || 0)) : 0;
  const minRaiseTotal = (game?.currentBet || 0) + (game?.minRaise || game?.config?.variant?.bigBlind || 20);
  const maxTotal = me ? me.bet + me.stack : 0;
  const potTotal = game?.potTotal || 0;

  const [rawRaise, setRaise] = useState(minRaiseTotal);
  // Clamp during render (not in an effect) so the value always tracks the spot.
  const raise = Math.min(Math.max(minRaiseTotal, rawRaise), maxTotal || minRaiseTotal);

  if (!me) return null;
  const canCheck = toCall === 0;
  const potFrac = (f) => setRaise(Math.min(maxTotal, Math.max(minRaiseTotal, Math.round(((game.currentBet || 0) + potTotal * f) / 10) * 10)));

  return (
    <div className={`action-bar ${isMyTurn ? 'action-bar--on' : ''}`}>
      {!isMyTurn ? (
        <div className="action-bar__wait">
          {game?.street === 'showdown' ? 'Hand complete — next hand starting…' : 'Waiting for other players…'}
        </div>
      ) : (
        <>
          <div className="action-bar__buttons">
            <button className="btn btn-red" onClick={() => onAct('fold')}>Fold</button>
            {canCheck
              ? <button className="btn btn-ghost" onClick={() => onAct('check')}>Check</button>
              : <button className="btn btn-accent" onClick={() => onAct('call')}>Call {toCall}</button>}
            {maxTotal > (game.currentBet || 0) && (
              <button className="btn btn-primary" onClick={() => onAct(canCheck ? 'bet' : 'raise', raise)}>
                {canCheck ? 'Bet' : 'Raise to'} {raise}{raise >= maxTotal ? ' (All-in)' : ''}
              </button>
            )}
          </div>
          {maxTotal > (game.currentBet || 0) && (
            <div className="action-bar__raise">
              <div className="raise-quick">
                <button onClick={() => potFrac(0.5)}>½ pot</button>
                <button onClick={() => potFrac(0.75)}>¾ pot</button>
                <button onClick={() => potFrac(1)}>pot</button>
                <button onClick={() => setRaise(maxTotal)}>all-in</button>
              </div>
              <input
                type="range" min={minRaiseTotal} max={maxTotal} step={10}
                value={Math.min(raise, maxTotal)}
                onChange={(e) => setRaise(+e.target.value)}
                className="raise-slider"
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
