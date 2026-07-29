const HAND_RANK = {
  'High Card': 1, 'Pair': 2, 'Two Pair': 3, 'Three of a Kind': 4,
  'Straight': 5, 'Flush': 6, 'Full House': 7, 'Four of a Kind': 8, 'Straight Flush': 9
};

function parseCard(c) {
  const code = c.replace('card_', '');
  const suit = code.slice(-1);
  const rankStr = code.slice(0, -1);
  let rank = parseInt(rankStr, 10);
  if (rankStr === 'J') rank = 11;
  else if (rankStr === 'Q') rank = 12;
  else if (rankStr === 'K') rank = 13;
  else if (rankStr === 'A') rank = 14;
  return { suit, rank, rankStr };
}

export function evaluateHand(holeCards, communityCards) {
  if (!holeCards || !holeCards[0] || !holeCards[1]) return '';
  const allCards = [...holeCards, ...communityCards].filter(Boolean).map(parseCard);
  if (allCards.length < 2) return '';
  allCards.sort((a, b) => b.rank - a.rank);

  const rankCounts = {};
  const suitCounts = {};
  allCards.forEach(c => {
    rankCounts[c.rank] = (rankCounts[c.rank] || 0) + 1;
    suitCounts[c.suit] = (suitCounts[c.suit] || 0) + 1;
  });

  const hasFlush = Object.values(suitCounts).some(n => n >= 5);

  let uniqueRanks = [...new Set(allCards.map(c => c.rank))];
  if (uniqueRanks.includes(14)) uniqueRanks.push(1);
  uniqueRanks.sort((a, b) => b - a);
  let run = 1, hasStraight = false;
  for (let i = 0; i < uniqueRanks.length - 1; i++) {
    if (uniqueRanks[i] - 1 === uniqueRanks[i + 1]) {
      if (++run >= 5) { hasStraight = true; break; }
    } else run = 1;
  }

  const counts = Object.values(rankCounts).sort((a, b) => b - a);
  if (hasFlush && hasStraight) return 'Straight Flush';
  if (counts[0] === 4) return 'Four of a Kind';
  if (counts[0] === 3 && counts[1] >= 2) return 'Full House';
  if (hasFlush) return 'Flush';
  if (hasStraight) return 'Straight';
  if (counts[0] === 3) return 'Three of a Kind';
  if (counts[0] === 2 && counts[1] === 2) return 'Two Pair';
  if (counts[0] === 2) return 'Pair';
  return 'High Card';
}

// Returns positive if a is better, negative if b is better
export function compareHands(playerA, playerB, communityCards) {
  const community = communityCards ? communityCards.filter(Boolean) : [];
  const rankA = HAND_RANK[evaluateHand(playerA.holeCards, community)] || 0;
  const rankB = HAND_RANK[evaluateHand(playerB.holeCards, community)] || 0;
  return rankA - rankB;
}
