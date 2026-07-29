import React, { useState } from 'react';
import './SettingsModal.css';

export default function SettingsModal({ onClose }) {
  const [activeTab, setActiveTab] = useState('SETTINGS');
  const [activeSetting, setActiveSetting] = useState('GAME SETTINGS');

  const renderSettingsContent = () => {
    if (activeSetting === 'GAME SETTINGS') {
      return (
        <div className="settings-pane">
          <div className="setting-row">
            <span className="setting-label">MAIN AUDIO</span>
            <div className="setting-control slider-control">
              <input type="range" defaultValue="100" />
              <span className="setting-value">100%</span>
            </div>
          </div>
          <div className="setting-row">
            <span className="setting-label">SOUND EFFECTS</span>
            <div className="setting-control slider-control">
              <input type="range" defaultValue="100" />
              <span className="setting-value">100%</span>
            </div>
          </div>
          <div className="setting-row">
            <span className="setting-label">EMOTE VOLUME</span>
            <div className="setting-control slider-control">
              <input type="range" defaultValue="100" />
              <span className="setting-value">100%</span>
            </div>
          </div>
          <div className="setting-row">
            <span className="setting-label">SHOW STICKERS</span>
            <div className="setting-control">
              <div className="toggle-switch on">ON</div>
            </div>
          </div>
          <div className="setting-row">
            <span className="setting-label">GRAPHICS QUALITY</span>
            <div className="setting-control">
              <select className="dropdown" defaultValue="HIGH">
                <option value="HIGH">HIGH</option>
                <option value="LOW">LOW</option>
              </select>
            </div>
          </div>
          <div className="save-btn-container">
            <button className="save-btn" onClick={onClose}>SAVE</button>
          </div>
        </div>
      );
    } else if (activeSetting === 'TABLE SETTINGS') {
      return (
        <div className="settings-pane">
          <div className="setting-row stack">
            <div className="setting-header">
              <span className="setting-label">TURN TIMER</span>
              <span className="setting-value big">18 <small>Seconds</small></span>
            </div>
            <p className="setting-desc">THE AMOUNT OF TIME THE PLAYER HAS FOR THEIR TURN.</p>
          </div>
          <div className="setting-row stack">
            <div className="setting-header">
              <span className="setting-label">STARTING BANK</span>
              <span className="setting-value big">$1000</span>
            </div>
            <p className="setting-desc">THE AMOUNT OF CHIPS A PLAYER STARTS WITH WHEN JOINING THE TABLE.</p>
          </div>
          <div className="setting-row stack">
            <div className="setting-header">
              <span className="setting-label">BIG BLIND</span>
              <span className="setting-value big">$10</span>
            </div>
            <p className="setting-desc">THE BIG BLIND IS THE MINIMUM BUY-IN BET FOR ALL PLAYERS AFTER THE SMALL BLIND IS RECEIVED.</p>
          </div>
          <div className="setting-row stack">
            <div className="setting-header">
              <span className="setting-label">SMALL BLIND</span>
              <span className="setting-value big">$5</span>
            </div>
            <p className="setting-desc">THE SMALL BLIND IS THE MINIMUM BUY-IN BET FOR THE HAND FOR THE PLAYER DIRECTLY AFTER THE DEALER.</p>
          </div>
        </div>
      );
    }
    return <div className="settings-pane empty">COMING SOON</div>;
  };

  return (
    <div className="settings-overlay">
      <div className="settings-modal">
        {/* Top Tabs */}
        <div className="modal-tabs">
          {['SETTINGS', 'LEADERBOARDS', 'PLAYER STATS'].map((tab) => (
            <button
              key={tab}
              className={`modal-tab ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab}
            </button>
          ))}
          <button className="modal-close" onClick={onClose}>✖</button>
        </div>

        {/* Body */}
        <div className="modal-body">
          {activeTab === 'SETTINGS' && (
            <div className="settings-layout">
              <div className="settings-sidebar">
                {['GAME SETTINGS', 'TABLE SETTINGS', 'HOW TO', 'SUPPORT'].map((item) => (
                  <button
                    key={item}
                    className={`sidebar-tab ${activeSetting === item ? 'active' : ''}`}
                    onClick={() => setActiveSetting(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
              <div className="settings-content">
                {renderSettingsContent()}
              </div>
            </div>
          )}

          {activeTab === 'LEADERBOARDS' && (
            <div className="leaderboard-layout">
              <div className="lb-header">
                <span className="lb-title">CHIP LEADER</span>
                <span className="lb-subtitle">CURRENT SEASON ENDS SEPTEMBER 30TH</span>
                <select className="dropdown lb-filter" defaultValue="TOP">
                  <option value="TOP">TOP</option>
                  <option value="FRIENDS">FRIENDS</option>
                </select>
              </div>
              <div className="lb-list">
                {[
                  { rank: 1, name: 'Fally', chips: '$3,000' },
                  { rank: 2, name: 'ayushkaim', chips: '$3,000' },
                  { rank: 3, name: 'Chetan', chips: '$3,000' },
                  { rank: 4, name: 'aaditya mathur', chips: '$3,000' },
                  { rank: 5, name: 'FALL', chips: '$3,000' },
                ].map((p) => (
                  <div className="lb-row" key={p.rank}>
                    <span className="lb-rank">{p.rank}</span>
                    <div className="lb-avatar bg-gradient"></div>
                    <span className="lb-name">{p.name}</span>
                    <div className="lb-chips">
                      <div className="chip-icon"></div>
                      <span>{p.chips}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'PLAYER STATS' && (
            <div className="stats-layout">
              <div className="stats-header">
                <div className="stats-profile">
                  <div className="stats-avatar bg-gradient">
                    <span className="level-badge">88</span>
                  </div>
                  <div className="stats-info">
                    <h2>aaditya mathur</h2>
                    <div className="xp-bar-container">
                      <div className="xp-bar"></div>
                      <span className="xp-text">450</span>
                    </div>
                  </div>
                </div>
                <div className="stats-grid">
                  <div className="stat-col">
                    <div className="stat-item"><span>HANDS WON</span><span>739</span></div>
                    <div className="stat-item"><span>BOT GAMES</span><span>374</span></div>
                    <div className="stat-item"><span>PVP GAMES</span><span>769</span></div>
                    <div className="stat-item"><span>TIME PLAYED</span><span>04:33:30</span></div>
                    <div className="stat-item"><span>TIME SPECTATED</span><span>06:11:28</span></div>
                  </div>
                  <div className="stat-col">
                    <div className="stat-item"><span>ALL INS</span><span>375</span></div>
                    <div className="stat-item"><span>BIGGEST BANK</span><span>$101,332</span></div>
                    <div className="stat-item"><span>BIGGEST POT</span><span>$9,000</span></div>
                    <div className="stat-item"><span>TIMES EMOTED</span><span>8</span></div>
                    <div className="stat-item"><span>STICKERS USED</span><span>42</span></div>
                  </div>
                </div>
              </div>
              <div className="stats-body-empty"></div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
