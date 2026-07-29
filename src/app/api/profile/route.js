// Profile + leaderboard read route (PRD §6.1, §8.6).
// GET ?userId=&name=            → the user's full progression state
// GET ?leaderboard=rating&format=nlhe → a ranked board
import { getUser } from '../../../../server/store.js';
import { leaderboard } from '../../../../server/store.js';
import { levelForXp } from '../../../domain/rating.js';
import { tierForRating } from '../../../domain/constants.js';

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const lb = searchParams.get('leaderboard');
  if (lb) {
    const format = searchParams.get('format') || 'nlhe';
    return Response.json({ leaderboard: leaderboard(lb, format, 25), kind: lb, format });
  }

  const userId = searchParams.get('userId');
  const name = searchParams.get('name');
  if (!userId) return Response.json({ error: 'userId required' }, { status: 400 });

  const u = getUser(userId, name);
  const lvl = levelForXp(u.xp);
  const tier = tierForRating(u.ratings.nlhe?.rating || 1000);
  return Response.json({
    profile: {
      id: u.id, name: u.displayName, createdAt: u.createdAt,
      xp: u.xp, level: lvl.level, levelInto: lvl.intoLevel, levelNeed: lvl.forNext,
      tier, coinBalance: u.coinBalance,
      ratings: u.ratings, puzzleRating: u.puzzleRating,
      powers: u.powers, showPoints: u.showPoints,
      stats: u.stats, flags: u.flags,
      ratingEvents: u.ratingEvents.slice(0, 25),
      xpEvents: u.xpEvents.slice(0, 25),
      grades: u.grades.slice(0, 40),
    },
  });
}
