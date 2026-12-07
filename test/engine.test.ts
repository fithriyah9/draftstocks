import { describe, it, expect } from 'vitest';
import { DraftEngine } from '../src/draft/engine.js';
import type { League, Team } from '../src/draft/types.js';

const engine = new DraftEngine();

function makeLeague(teamCount = 3, rosterSize = 2): League {
  const league = engine.createLeague({ id: 'L1', name: 'Test League', rosterSize });
  for (let i = 0; i < teamCount; i++) {
    const team: Team = { id: `T${i}`, name: `Team ${i}`, owner: `0xowner${i}` };
    engine.addTeam(league, team);
  }
  return league;
}

describe('DraftEngine lifecycle', () => {
  it('creates a league in forming status', () => {
    const league = engine.createLeague({ id: 'X', name: 'X', rosterSize: 3 });
    expect(league.status).toBe('forming');
    expect(league.maxTeams).toBe(12);
  });

  it('rejects duplicate team ids and teams beyond maxTeams', () => {
    const league = engine.createLeague({ id: 'X', name: 'X', rosterSize: 1, maxTeams: 2 });
    engine.addTeam(league, { id: 'A', name: 'A', owner: 'o' });
    expect(() => engine.addTeam(league, { id: 'A', name: 'A2', owner: 'o' })).toThrow();
    engine.addTeam(league, { id: 'B', name: 'B', owner: 'o' });
    expect(() => engine.addTeam(league, { id: 'C', name: 'C', owner: 'o' })).toThrow();
  });

  it('refuses to start with fewer than 2 teams', () => {
    const league = makeLeague(1, 2);
    expect(() => engine.startDraft(league)).toThrow();
  });

  it('runs a full snake draft with correct turn order', () => {
    const league = makeLeague(3, 2);
    engine.startDraft(league);
    expect(league.status).toBe('drafting');
    // order for 3 teams: T0 T1 T2 T2 T1 T0
    const turn1 = engine.currentPick(league);
    expect(turn1).toEqual({ overall: 1, round: 1, teamId: 'T0' });
    engine.makePick(league, 'T0', 'AAPL');
    engine.makePick(league, 'T1', 'MSFT');
    engine.makePick(league, 'T2', 'NVDA');
    const turn4 = engine.currentPick(league);
    expect(turn4?.teamId).toBe('T2'); // snake turn
    engine.makePick(league, 'T2', 'TSLA');
    engine.makePick(league, 'T1', 'AMZN');
    engine.makePick(league, 'T0', 'GOOGL');
    expect(league.status).toBe('awaitingLock');
    expect(league.picks).toHaveLength(6);
    expect(league.picks[3]).toMatchObject({ overall: 4, round: 2, teamId: 'T2', symbol: 'TSLA' });
    expect(engine.currentPick(league)).toBeNull();
  });

  it('rejects out-of-turn picks, unknown symbols, and duplicate symbols', () => {
    const league = makeLeague(3, 2);
    engine.startDraft(league);
    expect(() => engine.makePick(league, 'T1', 'AAPL')).toThrow(); // not T1's turn
    expect(() => engine.makePick(league, 'T0', 'ZZZZ')).toThrow(); // unknown symbol
    engine.makePick(league, 'T0', 'AAPL');
    engine.makePick(league, 'T1', 'MSFT');
    expect(() => engine.makePick(league, 'T2', 'AAPL')).toThrow(); // already drafted
  });

  it('rejects picks before the draft starts and after it ends', () => {
    const league = makeLeague(2, 1);
    expect(() => engine.makePick(league, 'T0', 'AAPL')).toThrow();
    engine.startDraft(league);
    engine.makePick(league, 'T0', 'AAPL');
    engine.makePick(league, 'T1', 'MSFT');
    expect(league.status).toBe('awaitingLock');
    expect(() => engine.makePick(league, 'T0', 'NVDA')).toThrow();
  });

  it('lock requires prices for every picked symbol', () => {
    const league = makeLeague(2, 1);
    engine.startDraft(league);
    engine.makePick(league, 'T0', 'AAPL');
    engine.makePick(league, 'T1', 'MSFT');
    expect(() =>
      engine.applyLockSnapshot(league, { takenAt: 1000, prices: { AAPL: 200 } }),
    ).toThrow(/MSFT/);
    engine.applyLockSnapshot(league, { takenAt: 1000, prices: { AAPL: 200, MSFT: 400 } });
    expect(league.status).toBe('locked');
  });

  it('settle requires the locked state and complete prices', () => {
    const league = makeLeague(2, 1);
    engine.startDraft(league);
    engine.makePick(league, 'T0', 'AAPL');
    engine.makePick(league, 'T1', 'MSFT');
    expect(() =>
      engine.settle(league, { takenAt: 2000, prices: { AAPL: 210, MSFT: 390 } }),
    ).toThrow(); // not locked yet
    engine.applyLockSnapshot(league, { takenAt: 1000, prices: { AAPL: 200, MSFT: 400 } });
    expect(() => engine.settle(league, { takenAt: 2000, prices: { AAPL: 210 } })).toThrow(/MSFT/);
    engine.settle(league, { takenAt: 2000, prices: { AAPL: 210, MSFT: 390 } });
    expect(league.status).toBe('settled');
  });
});
