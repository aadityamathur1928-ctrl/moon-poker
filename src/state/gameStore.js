import { create } from 'zustand';
import { evaluateHand, compareHands } from '../utils/pokerEvaluator';

export const TABLE_STATES = {
  WAITING:  'WAITING',
  DEALING:  'DEALING',
  PRE_FLOP: 'PRE_FLOP',
  FLOP:     'FLOP',
  TURN:     'TURN',
  RIVER:    'RIVER',
  SHOWDOWN: 'SHOWDOWN',
};

// ─── Deck helpers ────────────────────────────────────────────────────────────
const SUITS = ['S', 'H', 'D', 'C'];
const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];

function buildDeck() {
  const deck = [];
  for (const suit of SUITS)
    for (const rank of RANKS)
      deck.push(`card_${rank}${suit}`);
  return deck;
}

function shuffle(deck) {
  const d = [...deck];
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

// ─── Store ───────────────────────────────────────────────────────────────────
const useGameStore = create((set, get) => ({
  tableState:        TABLE_STATES.WAITING,
  roundNumber:       0,
  players:           [],          // set by GameShell before startGame
  localPlayerIndex:  0,
  dealerIndex:       0,
  activePlayerIndex: 1,
  communityCards:    [null, null, null, null, null],
  pot:               0,
  currentHighestBet: 0,
  smallBlind:        10,
  bigBlind:          20,
  isActionBarVisible: false,
  deck:              [],
  turnTimer:         18,
  timerIntervalId:   null,
  botTimeoutId:      null,

  // Called by GameShell to hydrate the player roster
  setPlayers: (players) => set({ players }),

  updateGameState: (partial) => {
    set(partial);
    if (partial.tableState === 'PRE_FLOP') {
      const state = get();
      // Initialize hasActed to false for all players
      const players = state.players.map(p => ({ ...p, hasActed: false }));
      set({ players });
      get()._startTurn(state.activePlayerIndex);
    }
  },

  // ── Start a fresh round ──────────────────────────────────────────────────
  startGame: () => {
    const state = get();
    const deck = shuffle(buildDeck());
    let deckIdx = 0;

    // Clear any active intervals/timeouts
    if (state.timerIntervalId) clearInterval(state.timerIntervalId);
    if (state.botTimeoutId) clearTimeout(state.botTimeoutId);

    const players = state.players.map(p => ({
      ...p,
      holeCards:    [deck[deckIdx++], deck[deckIdx++]],
      currentBet:   0,
      isFolded:     false,
      isAllIn:      false,
      lastAction:   null,
      handStrength: '',
      handRank:     0,
      hasActed:     false,
    }));

    // Assign blinds
    const sbIdx = 1 % players.length;
    const bbIdx = 2 % players.length;
    const sb = state.smallBlind;
    const bb = state.bigBlind;
    players[sbIdx].chips -= sb;
    players[sbIdx].currentBet = sb;
    players[bbIdx].chips -= bb;
    players[bbIdx].currentBet = bb;

    // Calculate initial hand strengths for all players (hole cards only)
    players.forEach(p => {
      if (p.id) p.handStrength = evaluateHand(p.holeCards, []);
    });

    set({
      tableState:        TABLE_STATES.DEALING,
      roundNumber:       state.roundNumber + 1,
      players,
      communityCards:    [null, null, null, null, null],
      pot:               sb + bb,
      currentHighestBet: bb,
      activePlayerIndex: 3 % players.length,
      deck:              deck.slice(deckIdx),
      isActionBarVisible: false,
      turnTimer:         18,
      timerIntervalId:   null,
      botTimeoutId:      null,
    });
  },

  // ── Player takes an action ───────────────────────────────────────────────
  playerAction: (action, raiseAmount = 0, playerIndex = 0) => {
    const state = get();

    // Clear timer and timeout
    if (state.timerIntervalId) clearInterval(state.timerIntervalId);
    if (state.botTimeoutId) clearTimeout(state.botTimeoutId);
    set({ timerIntervalId: null, botTimeoutId: null });

    const players = state.players.map(p => ({ ...p }));
    const player = players[playerIndex];
    if (!player) return;

    let pot = state.pot;
    let highestBet = state.currentHighestBet;

    if (action === 'FOLD') {
      player.isFolded = true;
      player.lastAction = 'Fold';
    } else if (action === 'CHECK') {
      const diff = highestBet - player.currentBet;
      if (diff > 0) {
        // It's actually a call
        player.chips = Math.max(0, player.chips - diff);
        player.currentBet = highestBet;
        pot += diff;
        player.lastAction = 'Call';
      } else {
        player.lastAction = 'Check';
      }
    } else if (action === 'RAISE') {
      const total = Math.max(highestBet + state.bigBlind, raiseAmount);
      const diff = total - player.currentBet;
      player.chips = Math.max(0, player.chips - diff);
      player.currentBet = total;
      pot += diff;
      highestBet = total;
      player.lastAction = `Raise $${total}`;
    }

    player.hasActed = true;
    if (player.chips === 0 && !player.isFolded) {
      player.isAllIn = true;
      if (action === 'RAISE') player.lastAction = 'All-In Raise';
      else if (action === 'CHECK' && highestBet > player.currentBet) player.lastAction = 'All-In Call';
    }

    if (action === 'RAISE') {
      // Reset hasActed for everyone else who is active and has chips
      players.forEach((p, idx) => {
        if (idx !== playerIndex && p.id && !p.isFolded && p.chips > 0) {
          p.hasActed = false;
        }
      });
    }

    players[playerIndex] = player;
    set({ players, pot, currentHighestBet: highestBet });

    // Check if only one player left unfolded
    const activePlayers = players.filter(p => p.id && !p.isFolded);
    if (activePlayers.length <= 1) {
      // Game over! Winner takes pot
      setTimeout(() => get()._endHandWithWinner(activePlayers[0]), 1000);
      return;
    }

    // Check if betting round is complete
    const activeNonAllIn = activePlayers.filter(p => p.chips > 0);
    const roundComplete = activeNonAllIn.every(p => p.hasActed && p.currentBet === highestBet);

    if (roundComplete) {
      // Advance betting round
      setTimeout(() => get()._advancePhase(), 800);
    } else {
      // Find next player to act
      const nextIdx = get()._findNextPlayer(playerIndex, players);
      get()._startTurn(nextIdx);
    }
  },

  _startTurn: (playerIndex) => {
    const state = get();
    // Stop any existing timers
    if (state.timerIntervalId) clearInterval(state.timerIntervalId);
    if (state.botTimeoutId) clearTimeout(state.botTimeoutId);

    // Set active player and reset timer to 18 seconds
    set({
      activePlayerIndex: playerIndex,
      turnTimer: 18,
      isActionBarVisible: playerIndex === state.localPlayerIndex,
    });

    // Start logical countdown
    const intervalId = setInterval(() => {
      const currentTimer = get().turnTimer;
      if (currentTimer <= 1) {
        clearInterval(get().timerIntervalId);
        set({ turnTimer: 0 });
        get()._handleTimerExpiration(playerIndex);
      } else {
        set({ turnTimer: currentTimer - 1 });
      }
    }, 1000);

    set({ timerIntervalId: intervalId });

    // If it's a bot, trigger bot logic
    if (playerIndex !== state.localPlayerIndex) {
      get()._runBotTurn(playerIndex);
    }
  },

  _handleTimerExpiration: (playerIndex) => {
    const state = get();
    const player = state.players[playerIndex];
    if (!player) return;

    const highestBet = state.currentHighestBet;
    const callDiff = highestBet - player.currentBet;
    const action = callDiff > 0 ? 'FOLD' : 'CHECK';

    get().playerAction(action, 0, playerIndex);
  },

  _findNextPlayer: (currentIndex, playersList) => {
    const len = playersList.length;
    let idx = (currentIndex + 1) % len;
    for (let count = 0; count < len; count++) {
      const p = playersList[idx];
      if (p && p.id && !p.isFolded && p.chips > 0) {
        return idx;
      }
      idx = (idx + 1) % len;
    }
    return currentIndex;
  },

  _findFirstActivePostFlop: () => {
    const state = get();
    const players = state.players;
    const dealer = state.dealerIndex;
    let idx = (dealer + 1) % players.length;
    for (let count = 0; count < players.length; count++) {
      const p = players[idx];
      if (p && p.id && !p.isFolded && p.chips > 0) {
        return idx;
      }
      idx = (idx + 1) % players.length;
    }
    return 0;
  },

  _runBotTurn: (botIndex) => {
    const state = get();
    const player = state.players[botIndex];
    if (!player || player.isFolded || player.chips <= 0 || !player.id) {
      get()._startTurn(get()._findNextPlayer(botIndex, state.players));
      return;
    }

    const handRankOrder = ['High Card','Pair','Two Pair','Three of a Kind','Straight','Flush','Full House','Four of a Kind','Straight Flush'];
    const handStrength = player.handStrength;
    const handIdx = handRankOrder.indexOf(handStrength);
    const rand = Math.random();
    const highestBet = state.currentHighestBet;
    const currentBet = player.currentBet;
    const callDiff = highestBet - currentBet;

    let action = 'CHECK';
    let raiseAmount = 0;

    if (handIdx >= 4 || rand > 0.35) {
      if (rand > 0.75 && player.chips > highestBet + 20) {
        action = 'RAISE';
        raiseAmount = highestBet + 20;
      } else {
        action = 'CHECK'; // Treated as Check/Call inside playerAction
      }
    } else {
      action = callDiff > 0 ? 'FOLD' : 'CHECK';
    }

    const thinkingDelay = 1500 + Math.random() * 1500;

    const timeoutId = setTimeout(() => {
      get().playerAction(action, raiseAmount, botIndex);
    }, thinkingDelay);

    set({ botTimeoutId: timeoutId });
  },

  _endHandWithWinner: (winner) => {
    const state = get();
    const players = state.players.map(p => {
      const isWinner = winner && p.id === winner.id;
      return {
        ...p,
        chips: isWinner ? p.chips + state.pot : (p.chips <= 0 ? 1000 : p.chips),
        currentBet:   0,
        holeCards:    [null, null],
        isFolded:     false,
        isAllIn:      false,
        lastAction:   isWinner ? 'Wins Pot' : p.lastAction,
        handStrength: '',
      };
    });

    set({
      tableState:        TABLE_STATES.SHOWDOWN,
      players,
      currentHighestBet: 0,
      activePlayerIndex: -1,
      isActionBarVisible: false,
    });
  },

  // ── Auto-advance the betting round ──────────────────────────────────────
  _advancePhase: () => {
    const state = get();
    if (state.tableState === TABLE_STATES.DEALING || state.tableState === TABLE_STATES.WAITING) return;

    // Stop and clear timers during transition
    if (state.timerIntervalId) clearInterval(state.timerIntervalId);
    if (state.botTimeoutId) clearTimeout(state.botTimeoutId);
    set({ timerIntervalId: null, botTimeoutId: null, activePlayerIndex: -1, isActionBarVisible: false });

    const deck = [...state.deck];
    let players = state.players.map(p => ({ ...p, currentBet: 0, hasActed: false }));
    const community = [...state.communityCards];
    let newState = {};
    const currentHighestBet = 0;

    const activePlayers = players.filter(p => p.id && !p.isFolded);

    if (activePlayers.length <= 1) {
      players.forEach(p => {
        if (p.id) p.handStrength = evaluateHand(p.holeCards, community.filter(Boolean));
      });
      set({ players, tableState: TABLE_STATES.SHOWDOWN, currentHighestBet });
      return;
    }

    if (state.tableState === TABLE_STATES.PRE_FLOP) {
      community[0] = deck.shift();
      community[1] = deck.shift();
      community[2] = deck.shift();
      players.forEach(p => {
        if (p.id) p.handStrength = evaluateHand(p.holeCards, community.slice(0,3).filter(Boolean));
      });
      newState = { tableState: TABLE_STATES.FLOP, communityCards: community, deck, players, currentHighestBet };
    } else if (state.tableState === TABLE_STATES.FLOP) {
      community[3] = deck.shift();
      players.forEach(p => {
        if (p.id) p.handStrength = evaluateHand(p.holeCards, community.slice(0,4).filter(Boolean));
      });
      newState = { tableState: TABLE_STATES.TURN, communityCards: community, deck, players, currentHighestBet };
    } else if (state.tableState === TABLE_STATES.TURN) {
      community[4] = deck.shift();
      players.forEach(p => {
        if (p.id) p.handStrength = evaluateHand(p.holeCards, community.filter(Boolean));
      });
      newState = { tableState: TABLE_STATES.RIVER, communityCards: community, deck, players, currentHighestBet };
    } else if (state.tableState === TABLE_STATES.RIVER) {
      players.forEach(p => {
        if (p.id) p.handStrength = evaluateHand(p.holeCards, community.filter(Boolean));
      });
      newState = { tableState: TABLE_STATES.SHOWDOWN, players, currentHighestBet };
    }

    if (Object.keys(newState).length > 0) {
      set(newState);

      // Start next turn after a 1.5s delay for community card dealing animations
      if (newState.tableState !== TABLE_STATES.SHOWDOWN) {
        setTimeout(() => {
          const firstActive = get()._findFirstActivePostFlop();
          get()._startTurn(firstActive);
        }, 1500);
      }
    }
  },

  // ── After showdown, start fresh round ───────────────────────────────────
  resetRound: () => {
    const state = get();
    if (state.timerIntervalId) clearInterval(state.timerIntervalId);
    if (state.botTimeoutId) clearTimeout(state.botTimeoutId);

    // Give winner pot (simplistic: give to player with best hand)
    const activePlayers = state.players.filter(p => p.id && !p.isFolded);
    const winner = activePlayers.sort((a,b) => compareHands(b, a, state.communityCards))[0];

    const players = state.players.map(p => ({
      ...p,
      chips:        p === winner ? p.chips + state.pot : (p.chips <= 0 ? 1000 : p.chips), // rebuy at 0
      currentBet:   0,
      holeCards:    [null, null],
      isFolded:     false,
      isAllIn:      false,
      lastAction:   null,
      handStrength: '',
    }));

    set({
      tableState:        TABLE_STATES.WAITING,
      communityCards:    [null, null, null, null, null],
      pot:               0,
      currentHighestBet: 0,
      players,
      isActionBarVisible: false,
      turnTimer:         18,
      timerIntervalId:   null,
      botTimeoutId:      null,
      activePlayerIndex: -1,
    });

    // Start next round immediately
    setTimeout(() => get().startGame(), 800);
  },

  setActionBarVisible: (v) => set({ isActionBarVisible: v }),

  getSnapshot: () => {
    const s = get();
    return {
      tableState:        s.tableState,
      roundNumber:       s.roundNumber,
      players:           s.players,
      localPlayerIndex:  s.localPlayerIndex,
      dealerIndex:       s.dealerIndex,
      activePlayerIndex: s.activePlayerIndex,
      communityCards:    s.communityCards,
      pot:               s.pot,
      currentHighestBet: s.currentHighestBet,
      smallBlind:        s.smallBlind,
      bigBlind:          s.bigBlind,
      isActionBarVisible: s.isActionBarVisible,
      turnTimer:         s.turnTimer,
    };
  },
}));

export default useGameStore;
if (typeof window !== 'undefined') window.useGameStore = useGameStore;
