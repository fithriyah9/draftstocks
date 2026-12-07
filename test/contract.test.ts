import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import Ganache from 'ganache';
import { JsonRpcProvider } from 'ethers';
import { runLifecycle } from './helpers/lifecycle.js';

describe('DraftRoom contract (local ganache chain)', () => {
  let server: any;
  let provider: JsonRpcProvider;

  beforeAll(async () => {
    server = (Ganache as any).server({ logging: { quiet: true } });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, () => resolve((server as any).address().port as number));
    });
    provider = new JsonRpcProvider(`http://127.0.0.1:${port}`);
  }, 30000);

  afterAll(async () => {
    await server.close();
  });

  test(
    'full lifecycle: deploy, snake draft, snapshots, client-side scoring from chain reads',
    async () => {
      const signers = [
        await provider.getSigner(0),
        await provider.getSigner(1),
        await provider.getSigner(2),
      ];
      const summary = await runLifecycle(signers);
      expect(summary.contractAddress).toMatch(/^0x[0-9a-fA-F]{40}$/);
      expect(summary.pickSequence).toEqual(['AAPL', 'MSFT', 'NVDA', 'TSLA', 'META', 'AMZN']);
      expect(summary.leaderboard.map((t) => t.teamId)).toEqual(['0', '1', '2']);
    },
    60000,
  );
});
