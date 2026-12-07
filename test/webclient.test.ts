import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import Ganache from 'ganache';
import { JsonRpcProvider } from 'ethers';
import { runLifecycle } from './helpers/lifecycle.js';
import { scoreLeague } from '../src/draft/scoring.js';
// The web app's chain client is plain ESM for the browser; import it as-is.
// @ts-expect-error no type declarations for the web module
import { DraftRoomReader } from '../web/chain-client.js';

describe('web chain-client (browser read path, run under Node)', () => {
  let server: any;
  let provider: JsonRpcProvider;
  let rpcUrl: string;

  beforeAll(async () => {
    server = (Ganache as any).server({ logging: { quiet: true } });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, () => resolve((server as any).address().port as number));
    });
    rpcUrl = `http://127.0.0.1:${port}`;
    provider = new JsonRpcProvider(rpcUrl);
  }, 30000);

  afterAll(async () => {
    await server.close();
  });

  test(
    'reads a settled league from chain and scores it identically to the ethers path',
    async () => {
      const signers = [
        await provider.getSigner(0),
        await provider.getSigner(1),
        await provider.getSigner(2),
      ];
      const summary = await runLifecycle(signers);

      const reader = new DraftRoomReader(rpcUrl, summary.contractAddress);
      expect(await reader.leagueCount()).toBe(1);
      const league = await reader.leagueFromChain(summary.leagueId);
      expect(league.name).toBe('Day 2 Lifecycle League');
      expect(league.status).toBe('settled');
      expect(league.teams.map((t: { name: string }) => t.name)).toEqual([
        'Alpha',
        'Bravo',
        'Charlie',
      ]);
      expect(league.picks.map((p: { symbol: string }) => p.symbol)).toEqual(
        summary.pickSequence,
      );
      expect(league.lockSnapshot?.prices.AAPL).toBe(300);
      expect(league.finalSnapshot?.prices.AMZN).toBe(240);

      const board = scoreLeague(league as never);
      expect(board.map((t) => t.teamId)).toEqual(
        summary.leaderboard.map((t) => t.teamId),
      );
      expect(board[0].totalReturnPct).toBeCloseTo(
        summary.leaderboard[0].totalReturnPct,
        10,
      );

      const turn = await reader.currentTurn(summary.leagueId);
      expect(turn.teamIndex).toBeNull();
    },
    60000,
  );
});
