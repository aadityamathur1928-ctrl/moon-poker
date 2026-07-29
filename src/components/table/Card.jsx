'use client';

// Playing-card renderer (DOM). Accepts a code like "card_10H" / "card_AS" or
// null (face-down). Suits colored; sized via the `size` prop.
const SUIT = { S: { s: '♠', c: '#1b2340' }, H: { s: '♥', c: '#ff5c74' }, D: { s: '♦', c: '#4da3ff' }, C: { s: '♣', c: '#45e6a4' } };

export default function Card({ code, size = 'md', wild = false, className = '' }) {
  if (!code) return <div className={`pc pc--back pc--${size} ${className}`} />;
  const body = code.replace('card_', '');
  const suitCh = body.slice(-1);
  const rank = body.slice(0, -1);
  const suit = SUIT[suitCh] || SUIT.S;
  const isWild = wild && (rank === 'J'); // visual hint only
  return (
    <div className={`pc pc--${size} ${isWild ? 'pc--wild' : ''} ${className}`} style={{ '--suit': suit.c }}>
      <span className="pc__rank">{rank}</span>
      <span className="pc__suit">{suit.s}</span>
    </div>
  );
}
