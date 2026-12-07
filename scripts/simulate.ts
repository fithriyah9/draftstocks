/**
 * DraftStocks — end-to-end skeleton simulation.
 *
 * Runs a complete league lifecycle against the deterministic fixture price
 * provider: create league -> snake draft -> lock snapshot -> settle snapshot
 * -> scored leaderboard. This proves the Day-1 skeleton end to end.
 *
 * SIMULATION ONLY. Fixture prices are synthetic. DraftStocks is a fantasy
 * game with read-only price data; it offers no trading to anyone.
 */
import { DraftEngine } from '../src/draft/engine.js';
import { scoreLeague } from '../src/draft/scoring.js';
import { STOCK_UNIVERSE } from '../src/universe.js';
import { FixturePriceProvider } from '../src/prices/fixture.js';
import { snapshotPrices } from '../src/prices/index.js';

const DAY = 86400;
const LOCK_AT = DAY * 20000; // fixed point in time -> fully deterministic run
const SETTLE_AT = LOCK_AT + 7 * DAY;

function hashScore(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

async function main(): Promise<void> {
  const prices = new FixturePriceProvider();
  const engine = new DraftEngine();

  const league = engine.createLeague({
    id: 'demo-league',
    name: 'DraftStocks Demo League',
    rosterSize: 3,
  });
  const teamNames = ['Bull Rush', 'Bear Necessities', 'Dividend Royalty', 'Momentum Surfers', 'Value Vault', 'Index Rebels'];
  teamNames.forEach((name, i) => {
    engine.addTeam(league, { id: `T${i}`, name, owner: `demo-${i}` });
  });
  engine.startDraft(league);

  const symbols = STOCK_UNIVERSE.map((s) => s.symbol);
  console.log(`\n=== DRAFT (${league.teams.length} teams, snake, roster ${league.rosterSize}) ===`);
  let turn = engine.currentPick(league);
  while (turn) {
    const taken = new Set(league.picks.map((p) => p.symbol));
    const available = symbols.filter((s) => !taken.has(s));
    const teamId = turn.teamId;
    const pick = available
      .map((s) => ({ s, score: hashScore(`${teamId}:${s}`) }))
      .sort((a, b) => b.score - a.score)[0].s;
    engine.makePick(league, teamId, pick);
    console.log(
      `Pick ${String(turn.overall).padStart(2)} (round ${turn.round})  ${league.teams.find((t) => t.id === teamId)?.name.padEnd(18)} -> ${pick}`,
    );
    turn = engine.currentPick(league);
  }

  const drafted = league.picks.map((p) => p.symbol);
  const lockSnap = await snapshotPrices(prices, drafted, LOCK_AT);
  engine.applyLockSnapshot(league, lockSnap);
  console.log('\n=== PORTFOLIOS LOCKED (fixture prices) ===');
  for (const team of league.teams) {
    const mine = league.picks.filter((p) => p.teamId === team.id).map((p) => p.symbol);
    console.log(`${team.name.padEnd(18)} ${mine.join(', ')}`);
  }

  const finalSnap = await snapshotPrices(prices, drafted, SETTLE_AT);
  engine.settle(league, finalSnap);

  console.log('\n=== LEADERBOARD (7 simulated days later) ===');
  const board = scoreLeague(league);
  board.forEach((score, i) => {
    const team = league.teams.find((t) => t.id === score.teamId);
    const detail = score.picks
      .map((p) => `${p.symbol} ${p.returnPct >= 0 ? '+' : ''}${p.returnPct.toFixed(2)}%`)
      .join('  ');
    console.log(
      `${i + 1}. ${team?.name.padEnd(18)} ${score.totalReturnPct >= 0 ? '+' : ''}${score.totalReturnPct.toFixed(2)}%   (${detail})`,
    );
  });
  console.log('\nEnd-to-end skeleton OK: draft -> lock -> settle -> leaderboard.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
