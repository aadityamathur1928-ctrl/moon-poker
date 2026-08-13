'use client';

// ═══════════════════════════════════════════════════════════════════════════
// SidePanel — tabbed dock beside the table: Chat, AI Buddy, and Hand log.
// Chat is server-relayed; Buddy calls /api/buddy (rules-only on rated tables).
// ═══════════════════════════════════════════════════════════════════════════

import { useEffect, useRef, useState } from 'react';
import { getIdentity } from '../../lib/identity';

export default function SidePanel({ chat, onSend, game, youSeat, rated, buddyEnabled }) {
  const [tab, setTab] = useState('chat');
  return (
    <div className="side-panel">
      <div className="side-tabs">
        <button className={tab === 'chat' ? 'active' : ''} onClick={() => setTab('chat')}>💬 Chat</button>
        {buddyEnabled && <button className={tab === 'buddy' ? 'active' : ''} onClick={() => setTab('buddy')}>🤖 Buddy</button>}
        <button className={tab === 'log' ? 'active' : ''} onClick={() => setTab('log')}>📜 Log</button>
      </div>
      {/* key on `tab` so switching panels replays a quick fade/slide-in */}
      <div className="side-body side-body--anim" key={tab}>
        {tab === 'chat' && <ChatTab chat={chat} onSend={onSend} />}
        {tab === 'buddy' && buddyEnabled && <BuddyTab game={game} youSeat={youSeat} rated={rated} />}
        {tab === 'log' && <LogTab game={game} />}
      </div>
    </div>
  );
}

function ChatTab({ chat, onSend }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  const me = getIdentity();
  useEffect(() => { ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: 'smooth' }); }, [chat]);
  const submit = (e) => { e.preventDefault(); if (text.trim()) { onSend(text.trim()); setText(''); } };
  return (
    <>
      <div className="chat-log" ref={ref}>
        {chat.length === 0 && (
          <div className="sp-empty">
            <span className="sp-empty__icon">💬</span>
            No messages yet
            <small>Say hi to the table 👋</small>
          </div>
        )}
        {chat.map((m) => (
          <div key={m.id} className={`chat-msg ${m.senderId === me.userId ? 'me' : ''}`}>
            <span className="chat-msg__who">{m.senderId === me.userId ? 'You' : m.sender}</span>
            <span className="chat-msg__text">{m.text}</span>
          </div>
        ))}
      </div>
      <form className="chat-input" onSubmit={submit}>
        <input className="input" placeholder="Message the table…" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} />
        <button className="chat-send" type="submit" disabled={!text.trim()} aria-label="Send message" title="Send">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4 20-7Z" /></svg>
        </button>
      </form>
    </>
  );
}

function BuddyTab({ game, youSeat, rated }) {
  const [msgs, setMsgs] = useState([{ role: 'buddy', text: rated ? 'Rated table — I can explain the rules, but no live strategy here (keeps ratings fair). Ask away!' : 'Hey! I’m your poker buddy. Ask me about odds, a spot, or the rules. I explain — the solver does the math.' }]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [persona, setPersona] = useState('coach');
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollTo(0, ref.current.scrollHeight); }, [msgs, busy]);

  const me = game?.players?.find((p) => p.seat === youSeat);
  const ask = async (type) => {
    const q = text.trim();
    if (!q && type !== 'odds') return;
    const question = type === 'odds' ? 'What are my pot odds and should I call?' : q;
    setMsgs((m) => [...m, { role: 'me', text: question }]);
    setText(''); setBusy(true);
    try {
      const body = { text: question, type, persona, rated };
      if (me && !rated) {
        body.hand = me.hole?.filter(Boolean);
        body.board = game.board?.filter(Boolean);
        const toCall = Math.max(0, (game.currentBet || 0) - (me.bet || 0));
        if (toCall > 0) body.potOdds = toCall / ((game.potTotal || 0) + toCall);
      }
      const r = await fetch('/api/buddy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json();
      setMsgs((m) => [...m, { role: 'buddy', text: d.text, grounded: d.grounded, fallback: d.fallback }]);
    } catch {
      setMsgs((m) => [...m, { role: 'buddy', text: 'I couldn’t reach my brain just now — try again in a sec.' }]);
    } finally { setBusy(false); }
  };

  return (
    <>
      <div className="buddy-personas">
        {['coach', 'shark', 'buddy'].map((p) => (
          <button key={p} className={`persona ${persona === p ? 'active' : ''}`} onClick={() => setPersona(p)}>{p}</button>
        ))}
      </div>
      <div className="chat-log" ref={ref}>
        {msgs.map((m, i) => (
          <div key={i} className={`buddy-msg ${m.role}`}>
            {m.role !== 'me' && <span className="buddy-msg__avatar">🤖</span>}
            <div className="buddy-msg__bubble">
              {m.text}
              {m.grounded && <span className="buddy-msg__tag">grounded in solver numbers</span>}
            </div>
          </div>
        ))}
        {busy && <div className="buddy-msg buddy"><span className="buddy-msg__avatar">🤖</span><div className="buddy-msg__bubble pulse">thinking…</div></div>}
      </div>
      <div className="buddy-quick">
        {!rated && <button className="btn btn-ghost btn-sm" onClick={() => ask('odds')} disabled={busy}>My odds?</button>}
        <button className="btn btn-ghost btn-sm" onClick={() => { setText('What are the rules for '); }} disabled={busy}>Rules</button>
      </div>
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); ask(rated ? 'rules' : 'strategy'); }}>
        <input className="input" placeholder={rated ? 'Ask about the rules…' : 'Ask your buddy…'} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>Ask</button>
      </form>
    </>
  );
}

// A readable play-by-play of the current hand: streets as dividers, each betting
// action as a line ("Nova raises to 60"), powers inline, and the result. No RNG
// hashes / seeds up front — those live in a collapsed "Fairness" footer.
const STREET_LABEL = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown' };
const ACTION_VERB = {
  fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises to', allin: 'is all-in',
};
function LogTab({ game }) {
  const nameOf = (seat) => game?.players?.find((p) => p.seat === seat)?.name || `Seat ${seat}`;
  const actions = game?.actions || [];
  const powers = game?.powersUsed || [];

  if (!game) return <div className="sp-empty"><span className="sp-empty__icon">📜</span>No active hand yet.</div>;

  // Group actions by street, in play order, interleaving powers by street.
  const byStreet = {};
  for (const a of actions) (byStreet[a.street] ||= []).push(a);
  for (const p of powers) (byStreet[p.street] ||= []).push({ ...p, isPower: true });
  const streets = ['preflop', 'flop', 'turn', 'river'].filter((s) => byStreet[s]?.length);

  return (
    <div className="sp-log">
      <div className="sp-log__head">
        <span className="sp-log__hand">Hand #{game.handNo}</span>
        <span className={`sp-log__street sp-log__street--${game.street}`}>{STREET_LABEL[game.street] || game.street}</span>
      </div>

      {streets.length === 0 && <div className="sp-log__wait">Waiting for the first action…</div>}

      {streets.map((st) => (
        <div key={st} className="sp-log__section">
          <div className="sp-log__label">{STREET_LABEL[st]}</div>
          {byStreet[st].map((a, i) => a.isPower ? (
            <div key={i} className="sp-log__line sp-log__line--power">
              <span className="sp-log__dot">⚡</span>
              <span><b>{nameOf(a.bySeat)}</b> used <b>{a.type}</b></span>
            </div>
          ) : (
            <div key={i} className="sp-log__line">
              <span className="sp-log__dot" />
              <span><b>{nameOf(a.seat)}</b> {ACTION_VERB[a.action] || a.action}{a.amount ? ` ${a.amount.toLocaleString()}` : ''}</span>
            </div>
          ))}
        </div>
      ))}

      {Array.isArray(game.winners) && game.winners.length > 0 && (
        <div className="sp-log__result">
          🏆 {game.winners.map((w) => `${nameOf(w.seat)} wins ${w.amount.toLocaleString()}`).join(' · ')}
        </div>
      )}

      {/* Provably-fair details tucked away at the bottom, not shoved in your face. */}
      <details className="sp-log__fair">
        <summary>Provably-fair details</summary>
        <div className="sp-log__fairrow"><span>RNG hash</span><code>{game.rngProof?.hash?.slice(0, 24)}…</code></div>
        {game.rngProof?.seed && <div className="sp-log__fairrow"><span>Seed (revealed)</span><code>{game.rngProof.seed.slice(0, 24)}…</code></div>}
      </details>
    </div>
  );
}
