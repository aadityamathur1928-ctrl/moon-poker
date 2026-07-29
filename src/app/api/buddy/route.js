// AI Buddy route (PRD §4.4). Normal/proactive modes, personality presets.
// "Never does the math" — the solver/equity numbers are passed IN; the LLM only
// explains. On Rated tables the buddy is rules-only (no live strategy).
// Falls back to canned heuristic replies if Azure is unconfigured.
import { azureChat, azureConfigured } from '../../../../server/azure.js';
import { quickLabel } from '../../../domain/evaluator.js';

const PERSONAS = {
  coach:  'a calm, encouraging poker coach who teaches fundamentals plainly',
  shark:  'a sharp, slightly cocky high-stakes pro who is blunt but fair',
  buddy:  'a fun, casual poker buddy who keeps it light and friendly',
};

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'bad json' }, { status: 400 }); }
  const { text, type = 'strategy', persona = 'coach', rated = false, hand, board, potOdds, equity } = body;

  // Rated tables: rules-only. Refuse live strategy to preserve standardization.
  if (rated && (type === 'strategy' || type === 'odds')) {
    return Response.json({
      text: "This is a Rated table — I can only explain the rules here, not live strategy. That keeps everyone's rating comparable. Ask me anything about how the game works!",
      grounded: false, rulesOnly: true,
    });
  }

  const handLabel = hand ? quickLabel(hand, board || [], []) : null;
  const facts = [];
  if (handLabel) facts.push(`Player holds: ${hand?.join(' ')} (${handLabel})`);
  if (board?.length) facts.push(`Board: ${board.join(' ')}`);
  if (typeof potOdds === 'number') facts.push(`Pot odds to call: ${(potOdds * 100).toFixed(1)}%`);
  if (typeof equity === 'number') facts.push(`Estimated equity: ${(equity * 100).toFixed(1)}%`);

  if (!azureConfigured()) {
    return Response.json({ text: heuristicReply(text, type, { handLabel, potOdds, equity }), grounded: !!facts.length, fallback: true });
  }

  const sys = `You are Moon Poker's AI Buddy — ${PERSONAS[persona] || PERSONAS.coach}. You explain poker concepts and reasoning. CRITICAL RULE: you NEVER compute equities or pot odds yourself — the solver already did, and any numbers are given to you as facts. You only interpret and explain them. Keep replies to 2-3 sentences, concrete and actionable. ${type === 'rules' ? 'This is a rules question — answer factually.' : ''}`;
  const usr = `${facts.length ? `Facts from the solver:\n${facts.join('\n')}\n\n` : ''}Player asks (${type}): ${text}`;

  const reply = await azureChat([
    { role: 'system', content: sys },
    { role: 'user', content: usr },
  ], { temperature: 0.7, maxTokens: 220 });

  return Response.json({ text: reply || heuristicReply(text, type, { handLabel, potOdds, equity }), grounded: !!facts.length, fallback: !reply });
}

function heuristicReply(text, type, { handLabel, potOdds, equity }) {
  if (type === 'rules') return 'In Hold’em you make your best five-card hand from your two hole cards plus the five community cards. Betting rounds are preflop, flop, turn, and river. Ask about a specific rule and I’ll break it down.';
  if (typeof equity === 'number' && typeof potOdds === 'number') {
    return equity > potOdds
      ? `You’re holding ${handLabel || 'this hand'} with ~${(equity * 100).toFixed(0)}% equity against pot odds of ~${(potOdds * 100).toFixed(0)}% — that’s a profitable call over the long run.`
      : `With ~${(equity * 100).toFixed(0)}% equity but ${(potOdds * 100).toFixed(0)}% pot odds, calling is -EV here. Fold unless you have a strong read or implied odds.`;
  }
  if (handLabel) return `You’ve got ${handLabel}. Think about your opponent’s range, your position, and the price you’re being offered before committing chips.`;
  return 'Play tight-aggressive: fold weak hands, bet your strong ones for value, and pay attention to position. What spot are you unsure about?';
}
