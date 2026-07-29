// Drill/Puzzle route (PRD §4.10, §8.5). GET → a fresh solver spot.
// POST { userId, puzzleId, chosen } → grades it, moves Puzzle Rating (Glicko-2),
// awards XP, and returns the solver's reasoning (LLM explanation if configured).
import { generatePuzzle, gradePuzzle } from '../../../domain/puzzles.js';
import { glickoUpdate, xpForHand } from '../../../domain/rating.js';
import { getUser, updateUser } from '../../../../server/store.js';
import { azureChat, azureConfigured } from '../../../../server/azure.js';

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const seed = searchParams.get('seed') || `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const p = generatePuzzle(seed);
  // Don't leak the answer to the client.
  const { solverBest, holeCodes, boardCodes, ...safe } = p;
  return Response.json({ puzzle: safe });
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'bad json' }, { status: 400 }); }
  const { userId, name, puzzleId, chosen } = body;
  if (!userId || !puzzleId || !chosen) return Response.json({ error: 'missing fields' }, { status: 400 });

  const puzzle = generatePuzzle(puzzleId);
  const { correct, close } = gradePuzzle(puzzle, chosen);

  getUser(userId, name);
  let ratingDelta = 0, before = 1000, after = 1000, xpAmount = 0;
  updateUser(userId, (u) => {
    before = u.puzzleRating.rating;
    // Score vs an "opponent" whose rating = the puzzle difficulty band.
    const oppRating = 900 + puzzle.difficulty * 90;
    const score = correct ? 1 : close ? 0.5 : 0;
    const next = glickoUpdate(u.puzzleRating, [{ rating: oppRating, rd: 90, score }]);
    after = next.rating;
    ratingDelta = after - before;
    u.puzzleRating = next;
    u.stats.puzzlesSolved += 1;
    const xp = xpForHand(30, score);
    xpAmount = xp.amount;
    u.xp += xp.amount;
    u.xpEvents.unshift({ puzzleId, ...xp, source: 'puzzle', settledAt: Date.now() });
    u.xpEvents = u.xpEvents.slice(0, 60);
  });

  const explanation = await explain(puzzle, chosen, correct);

  return Response.json({
    correct, close, solverBest: puzzle.solverBest,
    equity: puzzle.equity, potOdds: puzzle.potOdds,
    ratingDelta, before, after, xp: xpAmount,
    explanation,
  });
}

async function explain(puzzle, chosen, correct) {
  const facts = `Hand: ${puzzle.hole.join(' ')}. Board: ${puzzle.board.join(' ') || '(preflop)'}. Solver equity: ${(puzzle.equity * 100).toFixed(1)}%. Pot odds: ${(puzzle.potOdds * 100).toFixed(1)}%. Solver best action: ${puzzle.solverBest}. Player chose: ${chosen}.`;
  if (!azureConfigured()) {
    if (correct) return `Correct — ${chosen} is the solver’s pick. With ${(puzzle.equity * 100).toFixed(0)}% equity vs ${(puzzle.potOdds * 100).toFixed(0)}% pot odds, this is clearly the best line.`;
    return `The solver prefers ${puzzle.solverBest}. Your equity (${(puzzle.equity * 100).toFixed(0)}%) versus the pot odds (${(puzzle.potOdds * 100).toFixed(0)}%) points there — ${chosen} leaves EV on the table.`;
  }
  const reply = await azureChat([
    { role: 'system', content: 'You are a poker drill coach. The solver already computed all equities and the best action — you NEVER recompute, you only explain WHY the solver’s action is best, in 2 sentences. Be concrete and instructive.' },
    { role: 'user', content: facts },
  ], { temperature: 0.5, maxTokens: 160 });
  return reply || `Solver best: ${puzzle.solverBest}.`;
}
