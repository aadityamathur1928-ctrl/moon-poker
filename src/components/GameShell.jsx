"use client";
import React, { useRef, useEffect, useState } from 'react';
import { createPhaserGame } from '../phaser/PhaserGame';
import useGameStore from '../state/gameStore';
import SettingsModal from './SettingsModal';

const PLAYERS = [
  { id: 'user_aaditya', name: 'aaditya mathur', chips: 1500, avatarUrl: 'aaditya' },
  { id: 'user_fally',   name: 'Fally',          chips: 2000, avatarUrl: 'fally'   },
  { id: 'user_ayush',   name: 'ayushkaim',      chips: 1800, avatarUrl: 'ayushkaim'},
  { id: 'user_chetan',  name: 'Chetan',          chips: 2200, avatarUrl: 'chetan'  },
  { id: 'user_fall',    name: 'FALL',            chips: 1900, avatarUrl: 'fall'    },
];

function snapshotsEqual(a, b) {
  if (!a || !b) return false;
  // Compare the fields most critical for Phaser visual updates.
  // Avoid deep-comparing players array by reference since zustand
  // creates a new array on every set() call.
  if (a.tableState !== b.tableState) return false;
  if (a.pot !== b.pot) return false;
  if (a.roundNumber !== b.roundNumber) return false;
  if (a.activePlayerIndex !== b.activePlayerIndex) return false;
  if (a.currentHighestBet !== b.currentHighestBet) return false;
  if (a.turnTimer !== b.turnTimer) return false;
  // Community cards: compare slot-by-slot
  for (let i = 0; i < 5; i++) {
    if ((a.communityCards || [])[i] !== (b.communityCards || [])[i]) return false;
  }
  // Players: compare chips, lastAction, isFolded per seat
  const ap = a.players || [], bp = b.players || [];
  if (ap.length !== bp.length) return false;
  for (let i = 0; i < ap.length; i++) {
    if (ap[i].chips !== bp[i].chips) return false;
    if (ap[i].lastAction !== bp[i].lastAction) return false;
    if (ap[i].isFolded !== bp[i].isFolded) return false;
    if (ap[i].handStrength !== bp[i].handStrength) return false;
    if ((ap[i].holeCards || [])[0] !== (bp[i].holeCards || [])[0]) return false;
  }
  return true;
}

export default function GameShell() {
  const [showSettings, setShowSettings] = useState(false);
  const [raiseAmount, setRaiseAmount] = useState(100);
  const containerRef = useRef(null);
  const gameRef      = useRef(null);
  const prevSnapshot = useRef(null);

  // ── Mount Phaser once ────────────────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || gameRef.current) return;
    gameRef.current = createPhaserGame(containerRef.current);
    return () => { gameRef.current?.destroy(true); gameRef.current = null; };
  }, []);

  // ── Bridge: Zustand → Phaser ─────────────────────────────────────────────
  useEffect(() => {
    const unsub = useGameStore.subscribe(() => {
      const snap = useGameStore.getState().getSnapshot();
      const prev = prevSnapshot.current;
      if (snapshotsEqual(prev, snap)) return;
      prevSnapshot.current = snap;
      gameRef.current?.emitToTable('EXTERNAL_STATE_CHANGE', snap);
    });
    return unsub;
  }, []);

  // ── Seed players & start first game ─────────────────────────────────────
  useEffect(() => {
    const timer = setTimeout(() => {
      const store = useGameStore.getState();
      store.setPlayers(PLAYERS.map(p => ({ ...p, currentBet: 0, holeCards: [null,null], isFolded: false, isAllIn: false, lastAction: null, handStrength: '' })));
      store.startGame();
    }, 1200);
    return () => clearTimeout(timer);
  }, []);

  // ── Show action bar only during PRE_FLOP through RIVER ──────────────────
  const tableState = useGameStore(s => s.tableState);
  const activePlayerIndex = useGameStore(s => s.activePlayerIndex);
  const localPlayerIndex = useGameStore(s => s.localPlayerIndex);
  const isMyTurn = activePlayerIndex === localPlayerIndex && ['PRE_FLOP','FLOP','TURN','RIVER'].includes(tableState);
  const currentHighestBet = useGameStore(s => s.currentHighestBet);
  const players = useGameStore(s => s.players);
  const localPlayer = players[0] || {};
  const callAmount = Math.min(Math.max(0, currentHighestBet - (localPlayer.currentBet || 0)), localPlayer.chips || 0);
  const canCheck = callAmount === 0;

  const handleAction = (action) => {
    useGameStore.getState().playerAction(action, raiseAmount);
  };

  return (
    <div className="game-shell">
      {/* ── Phaser Canvas ── */}
      <div ref={containerRef} className="phaser-container" />

      {/* ── Top Left ── */}
      <div className="top-left-controls">
        <button className="chrome-btn chrome-btn--spectate">
          <span className="dot"></span> SPECTATE
        </button>
        <button className="chrome-btn chrome-btn--add-bot">
          <span className="plus">+</span> Add Bot
        </button>
      </div>

      {/* ── Top Right ── */}
      <div className="top-right-controls">
        <button className="icon-btn" title="Emotes">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm3.5 8c.83 0 1.5.67 1.5 1.5S16.33 13 15.5 13 14 12.33 14 11.5 14.67 10 15.5 10zm-7 0c.83 0 1.5.67 1.5 1.5S9.33 13 8.5 13 7 12.33 7 11.5 7.67 10 8.5 10zm3.5 7.5c-2.33 0-4.31-1.46-5.11-3.5h10.22c-.8 2.04-2.78 3.5-5.11 3.5z"/></svg>
        </button>
        <button className="icon-btn" title="Help">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 17h-2v-2h2v2zm2.07-7.75l-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H8c0-2.21 1.79-4 4-4s4 1.79 4 4c0 .88-.36 1.68-.93 2.25z"/></svg>
        </button>
        <button className="icon-btn" title="Settings" onClick={() => setShowSettings(true)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.488.488 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
        </button>
      </div>

      {/* ── Shop Banner ── */}
      <div className="shop-banner">
        <div className="shop-banner__header">SHOP</div>
        <div className="shop-banner__content">
          <span className="free-badge">FREE!</span>
          <div className="shop-items">🪙 🍀</div>
        </div>
      </div>

      {/* ── Right Sidebar ── */}
      <div className="right-sidebar">
        <button className="sidebar-scroll">▲</button>
        <div className="sidebar-items">
          <div className="sidebar-item">🐍</div>
          <div className="sidebar-item">☕</div>
          <div className="sidebar-item">📺</div>
          <div className="sidebar-item">🌟</div>
          <div className="sidebar-item">🐤</div>
        </div>
        <button className="sidebar-scroll">▼</button>
      </div>

      {/* ── Action Bar ── */}
      <div className={`action-bar ${isMyTurn ? 'action-bar--visible' : ''}`}
           style={{ visibility: isMyTurn ? 'visible' : 'hidden' }}>

        <button className="btn btn--fold" id="btn-fold"
                onClick={() => handleAction('FOLD')}>
          Fold
        </button>

        <button className="btn btn--call" id="btn-call"
                onClick={() => handleAction('CHECK')}>
          {canCheck ? 'Check' : `Call $${callAmount}`}
        </button>

        <div className="raise-control">
          <div className="raise-slider">
            <input type="range" className="raise-slider__track" id="raise-slider"
                   min={currentHighestBet + 20} max={localPlayer.chips || 1000}
                   value={raiseAmount}
                   onChange={e => setRaiseAmount(Number(e.target.value))} />
          </div>
          <button className="btn btn--raise" id="btn-raise"
                  onClick={() => handleAction('RAISE')}>
            Raise <span className="btn__amount">${raiseAmount}</span>
          </button>
        </div>
      </div>

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  );
}
