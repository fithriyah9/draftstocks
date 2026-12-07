import { describe, it, expect } from 'vitest';
import { scoreLeague } from '../src/draft/scoring.js';
import type { League } from '../src/draft/types.js';

function settledLeague(): League {
  return {
    id: 'L',
    name: 'Scoring League',
    status: 'settled',
    rosterSize: 2,
    maxTeams: 12,
    teams: [
      { id: 'T0', name: 'Alpha', owner: 'o0' },
      { id: 'T1', name: 'Beta', owner: 'o1' },
    ],
    picks: [
      { overall: 1, round: 1, teamId: 'T0', symbol: 'AAPL' },
      { overall: 2, round: 1, teamId: 'T1', symbol: 'MSFT' },
      { overall: 3, round: 2, teamId: 'T1', symbol: 'NVDA' },
      { overall: 4, round: 2, teamId: 'T0', symbol: 'TSLA' },
    ],
    lockSnapshot: {
      takenAt: 1000,
      prices: { AAPL: 100, MSFT: 200, NVDA: 50, TSLA: 100 },
    },
    finalSnapshot: {
      takenAt: 2000,
      prices: { AAPL: 110, MSFT: 190, NVDA: 60, TSLA: 90 },
    },
  };
}

describe('scoreLeague', () => {
  it('computes per-pick returns and equal-weight team means', () => {
    const scores = scoreLeague(settledLeague());
    const t0 = scores.find((s) => s.teamId === 'T0')!;
    const t1 = scores.find((s) => s.teamId === 'T1')!;
    // T0: AAPL +10%, TSLA -10% -> mean 0
    expect(t0.totalReturnPct).toBeCloseTo(0, 10);
    // T1: MSFT -5%, NVDA +20% -> mean 7.5
    expect(t1.totalReturnPct).toBeCloseTo(7.5, 10);
    expect(t0.picks.find((p) => p.symbol === 'AAPL')?.returnPct).toBeCloseTo(10, 10);
    expect(t1.picks.find((p) => p.symbol === 'NVDA')?.returnPct).toBeCloseTo(20, 10);
  });

  it('sorts the leaderboard descending', () => {
    const scores = scoreLeague(settledLeague());
    expect(scores[0].teamId).toBe('T1');
    expect(scores[1].teamId).toBe('T0');
  });

  it('throws without both snapshots', () => {
    const league = settledLeague();
    delete league.finalSnapshot;
    expect(() => scoreLeague(league)).toThrow();
  });
});
