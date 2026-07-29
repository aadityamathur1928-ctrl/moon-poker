'use client';

// ═══════════════════════════════════════════════════════════════════════════
// PokerTable — DOM renderer for the server-authoritative redacted GameState.
// Seats laid out around an ellipse; board + pot in the middle; per-seat cards,
// stacks, bets, dealer/turn markers, fold dimming, showdown reveals & winners.
// ═══════════════════════════════════════════════════════════════════════════

import { useMemo } from 'react';
import Card from './Card';

function seatCoords(count) {
  // Bottom-center is the hero (seat slot 0 of the arrangement); spread the rest.
  const positions = [];
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const angle = Math.PI / 2 + t * Math.PI * 2; // start at bottom, clockwise
    positions.push({
      x: 50 + 46 * Math.cos(angle),
      y: 50 + 40 * Math.sin(angle),
    });
  }
  return positions;
}

export default function PokerTable({ game, youSeat, room }) {
  const seats = room?.seats || [];
  const wild = (game?.config?.variant?.wildRanks?.length || 0) > 0;

  // Build a stable seat list from room seats; overlay engine player data.
  const engineBySeat = useMemo(() => {
    const m = {};
    (game?.players || []).forEach((p) => { m[p.seat] = p; });
    return m;
  }, [game]);

  // Order occupied seats so YOUR seat renders at the bottom-center slot.
  const occupiedRaw = seats.filter((s) => s.occupant);
  const youPos = occupiedRaw.findIndex((s) => s.index === youSeat);
  const occupied = youPos > 0
    ? [...occupiedRaw.slice(youPos), ...occupiedRaw.slice(0, youPos)]
    : occupiedRaw;
  const coords = seatCoords(Math.max(occupied.length, 2));

  const winnersBySeat = {};
  (game?.winners || []).forEach((w) => { winnersBySeat[w.seat] = (winnersBySeat[w.seat] || 0) + w.amount; });

  return (
    <div className="poker-felt">
      <div className="felt-ellipse">
        <div className="felt-rim" />
        <div className="felt-surface" />

        {/* Center: pot + board */}
        <div className="felt-center">
          {game && (
            <>
              <div className="pot-pill">
                <span className="pot-label">POT</span>
                <span className="pot-value">{fmt(game.potTotal || 0)}</span>
              </div>
              <div className="board-row">
                {[0, 1, 2, 3, 4].map((i) => (
                  <Card key={i} code={game.board?.[i] || null} size="board" wild={wild} className={game.board?.[i] ? 'dealt' : 'empty'} />
                ))}
              </div>
              {game.street === 'showdown' && game.winners?.length > 0 && (
                <div className="showdown-banner">
                  {game.winners.map((w, i) => (
                    <span key={i}>{seatName(seats, w.seat)} wins {fmt(w.amount)}{w.hand ? ` · ${w.hand}` : ''}</span>
                  )).slice(0, 3)}
                </div>
              )}
            </>
          )}
        </div>

        {/* Seats */}
        {occupied.map((seat, i) => {
          const p = engineBySeat[seat.index];
          const isYou = seat.index === youSeat;
          const isTurn = game?.toActSeat === seat.index;
          const isButton = game?.button === seat.index;
          const folded = p?.folded;
          const win = winnersBySeat[seat.index];
          const pos = coords[i];
          return (
            <div
              key={seat.index}
              className={`seat ${isYou ? 'seat--you' : ''} ${isTurn ? 'seat--turn' : ''} ${folded ? 'seat--folded' : ''} ${win ? 'seat--win' : ''}`}
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
            >
              {/* Cards */}
              {p && (
                <div className="seat__cards">
                  <Card code={p.hole?.[0]} size="seat" wild={wild} />
                  <Card code={p.hole?.[1]} size="seat" wild={wild} />
                </div>
              )}
              <div className="seat__badge">
                <div className="seat__avatar">
                  {seat.occupant.isBot ? '🤖' : (seat.occupant.name || '?').slice(0, 2).toUpperCase()}
                </div>
                <div className="seat__meta">
                  <div className="seat__name">
                    {seat.occupant.name || 'Player'}
                    {isButton && <span className="seat__btn">D</span>}
                  </div>
                  <div className="seat__stack">{fmt(p ? p.stack : seat.stack)}</div>
                </div>
                {seat.status === 'busted' && <span className="seat__busted">BUST</span>}
              </div>
              {/* Made-hand label. The server only sends handLabel for hands this
                  viewer may see (self every street; opponents when revealed), so
                  rendering whenever present stays fair. */}
              {p?.handLabel && !folded && (
                <div className={`seat__hand ${isYou ? 'seat__hand--you' : ''}`}>{p.handLabel}</div>
              )}
              {p?.lastAction && !folded && game?.street !== 'showdown' && (
                <div className="seat__action">{p.lastAction}</div>
              )}
              {p?.bet > 0 && <div className="seat__bet">🪙 {p.bet}</div>}
              {win > 0 && <div className="seat__winchip">+{fmt(win)}</div>}
              {isTurn && <TurnRing />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TurnRing() {
  return <svg className="turn-ring" viewBox="0 0 100 100"><circle cx="50" cy="50" r="47" /></svg>;
}

function fmt(n) {
  if (n == null) return '—';
  return n >= 1000 ? `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}K` : `${n}`;
}
function seatName(seats, idx) { return seats.find((s) => s.index === idx)?.occupant?.name || `Seat ${idx}`; }
