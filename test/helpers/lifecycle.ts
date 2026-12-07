/**
 * Full DraftRoom lifecycle against any ethers provider (local ganache,
 * ganache fork of Base Sepolia, or real Base Sepolia with a funded signer):
 * deploy -> create -> join x3 -> start -> snake draft (turn order cross-checked
 * against the TS snake implementation) -> lock snapshot -> final snapshot ->
 * rebuild a TS League purely from chain reads -> score it client-side.
 *
 * Throws on the first failed expectation; returns a summary on success.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContractFactory, type Signer } from 'ethers';
import { draftOrder } from '../../src/draft/snake.js';
import { scoreLeague, type TeamScore } from '../../src/draft/scoring.js';
import type { League } from '../../src/draft/types.js';

const artifactPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'contracts',
  'DraftRoom.artifact.json',
);

export interface LifecycleSummary {
  contractAddress: string;
  leagueId: number;
  pickSequence: string[];
  leaderboard: TeamScore[];
}

function assert(cond: boolean, label: string): void {
  if (!cond) throw new Error(`lifecycle assertion failed: ${label}`);
}

// Revert probes use .staticCall (eth_call simulation), NOT full transactions:
// in this ganache + ethers v6 environment, a full-call probe of pick() that
// reverts inside its external self-call (currentTurn) leaves the signer's
// subsequent legitimate pick() reverting "not your turn" at estimateGas time,
// even though every view reports correct state and the same pick succeeds
// through a fresh provider instance (bisected + verified 2026-12-08 — an
// environment quirk, not a contract bug). staticCall probes are pure
// simulations: they surface the revert reason and touch nothing.
async function expectRevert(p: Promise<unknown>, needle: string, label: string): Promise<void> {
  try {
    await p;
  } catch (err) {
    // ethers v6 often hides the reason behind "missing revert data"; the
    // provider's own message (with the revert string) sits in err.info.
    const haystack =
      (err instanceof Error ? err.message : String(err)) +
      ' | ' +
      JSON.stringify((err as { info?: unknown })?.info ?? '');
    assert(
      haystack.includes(needle),
      `${label}: expected revert containing "${needle}", got: ${haystack.slice(0, 240)}`,
    );
    return;
  }
  throw new Error(`lifecycle assertion failed: ${label}: expected revert "${needle}", tx succeeded`);
}

const E8 = (n: number): bigint => BigInt(Math.round(n * 1e8));

export async function runLifecycle(
  signers: Signer[],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  existingContract?: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<LifecycleSummary> {
  const [commissioner, s1, s2] = signers;
  // ethers v6 returns dynamically-typed contracts; method access is runtime-checked by the lifecycle assertions.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let room: any;
  if (existingContract) {
    room = existingContract;
  } else {
    const artifact = JSON.parse(readFileSync(artifactPath, 'utf8'));
    const factory = new ContractFactory(artifact.abi, artifact.bytecode, commissioner);
    room = await factory.deploy();
    await room.waitForDeployment();
  }
  const contractAddress = await room.getAddress();

  // --- create + join ---
  const createTx = await room.connect(commissioner).createLeague('Day 2 Lifecycle League', 2, 4);
  const createRcpt = await createTx.wait();
  // leagueId is the index of the new league: leagueCount - 1
  const leagueId = Number(await room.leagueCount()) - 1;
  assert(createRcpt.status === 1, 'createLeague receipt');

  const teamNames = ['Alpha', 'Bravo', 'Charlie'];
  const teamSigners = [commissioner, s1, s2];
  for (let i = 0; i < 3; i++) {
    const tx = await room.connect(teamSigners[i]).joinLeague(leagueId, teamNames[i]);
    await tx.wait();
  }
  await expectRevert(
    room.connect(s1).joinLeague.staticCall(leagueId, 'Bravo Again'),
    'already joined',
    'duplicate join',
  );

  // --- start ---
  await expectRevert(room.connect(s1).startDraft.staticCall(leagueId), 'only commissioner', 'start by non-commissioner');
  await (await room.connect(commissioner).startDraft(leagueId)).wait();

  // --- draft: 3 teams x roster 2, snake order from the TS implementation ---
  const symbolsByTeam: string[][] = [
    ['AAPL', 'AMZN'], // team 0: round 1 pick 1, round 2 pick 6
    ['MSFT', 'META'], // team 1: round 1 pick 2, round 2 pick 5
    ['NVDA', 'TSLA'], // team 2: round 1 pick 3, round 2 pick 4
  ];
  const order = draftOrder(3, 2); // [0,1,2,2,1,0]
  const flatPicks = order.map((teamIdx, i) => {
    const roundPicksBefore = order.slice(0, i).filter((t) => t === teamIdx).length;
    return { teamIdx, symbol: symbolsByTeam[teamIdx][roundPicksBefore] };
  });

  const { encodeBytes32String } = await import('ethers');
  const pickSequence: string[] = [];
  for (let i = 0; i < flatPicks.length; i++) {
    const { teamIdx, symbol } = flatPicks[i];
    const [turnTeam, turnRound] = await room.currentTurn(leagueId);
    assert(Number(turnTeam) === teamIdx, `pick ${i + 1}: on-chain turn team ${turnTeam} != TS order ${teamIdx}`);
    assert(Number(turnRound) === Math.floor(i / 3) + 1, `pick ${i + 1}: round`);
    if (i === 0) {
      await expectRevert(
        room.connect(teamSigners[1]).pick.staticCall(leagueId, encodeBytes32String('MSFT')),
        'not your turn',
        'out-of-turn pick',
      );
    }
    if (i === 1) {
      await expectRevert(
        room.connect(teamSigners[1]).pick.staticCall(leagueId, encodeBytes32String('AAPL')),
        'symbol already drafted',
        'duplicate symbol pick',
      );
    }
    const tx = await room
      .connect(teamSigners[teamIdx])
      .pick(leagueId, encodeBytes32String(symbol));
    await tx.wait();
    pickSequence.push(symbol);
  }

  let info = await room.getLeague(leagueId);
  assert(Number(info.status) === 2, `after draft status should be AwaitingLock(2), got ${info.status}`);

  // --- snapshots ---
  const drafted = [...new Set(pickSequence)];
  const lockPrices: Record<string, number> = {
    AAPL: 300, MSFT: 400, NVDA: 200, TSLA: 250, META: 500, AMZN: 200,
  };
  const finalPrices: Record<string, number> = {
    AAPL: 330, MSFT: 420, NVDA: 180, TSLA: 250, META: 475, AMZN: 240,
  };
  const symBytes = drafted.map((s) => encodeBytes32String(s));

  await expectRevert(
    room.connect(commissioner).postLockSnapshot.staticCall(
      leagueId,
      symBytes.slice(1),
      drafted.slice(1).map((s) => E8(lockPrices[s])),
    ),
    'must price every drafted symbol',
    'incomplete lock snapshot',
  );
  await (
    await room.connect(commissioner).postLockSnapshot(
      leagueId,
      symBytes,
      drafted.map((s) => E8(lockPrices[s])),
    )
  ).wait();
  info = await room.getLeague(leagueId);
  assert(Number(info.status) === 3, `after lock status should be Locked(3), got ${info.status}`);

  await (
    await room.connect(commissioner).postFinalSnapshot(
      leagueId,
      symBytes,
      drafted.map((s) => E8(finalPrices[s])),
    )
  ).wait();
  info = await room.getLeague(leagueId);
  assert(Number(info.status) === 4, `after final status should be Settled(4), got ${info.status}`);

  // --- rebuild the TS League purely from chain reads and score it ---
  const [owners, names] = await room.getTeams(leagueId);
  const [pickTeams, pickSymbols, pickRounds] = await room.getPicks(leagueId);
  const { decodeBytes32String } = await import('ethers');
  const lockRaw: bigint[] = await room.snapshotPrices(leagueId, false, symBytes);
  const finalRaw: bigint[] = await room.snapshotPrices(leagueId, true, symBytes);
  const toPriceMap = (raw: bigint[]): Record<string, number> => {
    const out: Record<string, number> = {};
    drafted.forEach((s, i) => (out[s] = Number(raw[i]) / 1e8));
    return out;
  };

  const league: League = {
    id: String(leagueId),
    name: info.name,
    status: 'settled',
    rosterSize: Number(info.rosterSize),
    maxTeams: Number(info.maxTeams),
    teams: (owners as string[]).map((owner, i) => ({
      id: String(i),
      name: (names as string[])[i],
      owner,
    })),
    picks: (pickSymbols as string[]).map((sym, i) => ({
      overall: i + 1,
      round: Number((pickRounds as bigint[])[i]),
      teamId: String(Number((pickTeams as bigint[])[i])),
      symbol: decodeBytes32String(sym),
    })),
    lockSnapshot: { takenAt: Number(info.lockTakenAt), prices: toPriceMap(lockRaw) },
    finalSnapshot: { takenAt: Number(info.finalTakenAt), prices: toPriceMap(finalRaw) },
  };
  const leaderboard = scoreLeague(league);
  // Expected: Alpha (300->330 = +10%, 200->240 = +20%) = +15%
  //           Bravo (400->420 = +5%, 500->475 = -5%) = 0%
  //           Charlie (200->180 = -10%, 250->250 = 0%) = -5%
  assert(Math.abs(leaderboard[0].totalReturnPct - 15) < 1e-9, 'leaderboard #1 = Alpha +15%');
  assert(leaderboard[0].teamId === '0', 'leaderboard #1 team is Alpha (0)');
  assert(Math.abs(leaderboard[1].totalReturnPct - 0) < 1e-9, 'leaderboard #2 = Bravo 0%');
  assert(Math.abs(leaderboard[2].totalReturnPct - -5) < 1e-9, 'leaderboard #3 = Charlie -5%');

  return { contractAddress, leagueId, pickSequence, leaderboard };
}
