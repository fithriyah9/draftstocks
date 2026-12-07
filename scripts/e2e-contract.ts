/**
 * DraftRoom end-to-end runs beyond the hermetic vitest suite.
 *
 *   npx tsx scripts/e2e-contract.ts fork
 *     Full lifecycle on a ganache fork of Base Sepolia (real chain state,
 *     local execution).
 *   npx tsx scripts/e2e-contract.ts deploy-sepolia
 *     Deploy to REAL Base Sepolia using the testnet-only deployer key in
 *     ../hidden_files/testnet-deployer.json (generate it first with
 *     scripts/gen-deployer.ts). Fails with a precise message if the deployer
 *     has no testnet ETH — fund it from a Base Sepolia faucet, never with
 *     real assets.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ganache from 'ganache';
import { ContractFactory, JsonRpcProvider, Wallet, formatEther } from 'ethers';
import { runLifecycle } from '../test/helpers/lifecycle.js';

const mode = process.argv[2];
const artifact = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'contracts', 'DraftRoom.artifact.json'), 'utf8'),
);

function printSummary(label: string, s: Awaited<ReturnType<typeof runLifecycle>>): void {
  console.log(`${label}: contract ${s.contractAddress}, league ${s.leagueId}`);
  console.log(`  picks: ${s.pickSequence.join(' -> ')}`);
  for (const t of s.leaderboard) {
    console.log(`  team ${t.teamId}: ${t.totalReturnPct.toFixed(2)}% (${t.picks.map((p) => `${p.symbol} ${p.returnPct.toFixed(1)}%`).join(', ')})`);
  }
}

if (mode === 'fork') {
  // This VM's egress goes through an HTTP CONNECT proxy that Node's fetch
  // honors (NODE_USE_ENV_PROXY=1) but ganache's fork client does not — a
  // direct fork URL dies with TLS EPROTO. Relay fork traffic through a local
  // forwarder that uses fetch, and point ganache at the relay.
  const { createServer } = await import('node:http');
  const relay = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c as Buffer));
    req.on('end', async () => {
      try {
        const upstream = await fetch('https://sepolia.base.org', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: Buffer.concat(chunks),
        });
        const text = await upstream.text();
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(text);
      } catch (err) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: String(err) } }));
      }
    });
  });
  await new Promise<void>((resolve) => relay.listen(0, '127.0.0.1', resolve));
  const relayPort = (relay.address() as { port: number }).port;

  const server = (Ganache as any).server({
    logging: { quiet: true },
    fork: { url: `http://127.0.0.1:${relayPort}` },
  });
  await server.listen(0);
  const port = (server as any).address().port as number;
  const provider = new JsonRpcProvider(`http://127.0.0.1:${port}`);
  const block = await provider.getBlockNumber();
  console.log(`Fork of Base Sepolia at block ${block}`);
  const signers = [await provider.getSigner(0), await provider.getSigner(1), await provider.getSigner(2)];
  const summary = await runLifecycle(signers);
  printSummary('FORK LIFECYCLE OK', summary);
  await server.close();
  relay.close();
} else if (mode === 'deploy-sepolia') {
  const keyPath = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'hidden_files', 'testnet-deployer.json');
  const { privateKey, address } = JSON.parse(readFileSync(keyPath, 'utf8'));
  const provider = new JsonRpcProvider('https://sepolia.base.org');
  const wallet = new Wallet(privateKey, provider);
  if (wallet.address !== address) throw new Error('deployer key/address mismatch');
  const balance = await provider.getBalance(address);
  console.log(`Deployer ${address} balance: ${formatEther(balance)} ETH (Base Sepolia)`);
  if (balance === 0n) {
    console.error(
      'BLOCKED: deployer has 0 Base Sepolia ETH. Fund it from a Base Sepolia faucet (testnet only), then re-run.',
    );
    process.exit(2);
  }
  const factory = new ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const room = await factory.deploy();
  await room.waitForDeployment();
  const addr = await room.getAddress();
  const tx = await (room as any).createLeague('DraftStocks Sepolia Smoke League', 2, 4);
  await tx.wait();
  console.log(`DEPLOYED DraftRoom to Base Sepolia: ${addr}`);
  console.log(`Smoke league created: leagueCount=${await (room as any).leagueCount()}`);
} else {
  console.error('usage: e2e-contract.ts <fork|deploy-sepolia>');
  process.exit(1);
}
