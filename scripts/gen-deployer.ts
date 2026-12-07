/**
 * Generate the throwaway Base Sepolia deployer key (testnet ONLY — never
 * fund it with real assets, never use it on mainnet). Writes
 * ../hidden_files/testnet-deployer.json with mode 0600 and prints only the
 * public address. Refuses to overwrite an existing key.
 *
 * Usage: npx tsx scripts/gen-deployer.ts
 */
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Wallet } from 'ethers';

const outPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'hidden_files',
  'testnet-deployer.json',
);
if (existsSync(outPath)) {
  console.error(`Refusing to overwrite existing ${outPath}`);
  process.exit(1);
}
const wallet = Wallet.createRandom();
writeFileSync(
  outPath,
  JSON.stringify(
    {
      address: wallet.address,
      privateKey: wallet.privateKey,
      note: 'TESTNET ONLY (Base Sepolia). Throwaway deployer for DraftStocks. Never fund with real assets.',
      createdAt: new Date().toISOString(),
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
console.log(`Deployer address (Base Sepolia, testnet only): ${wallet.address}`);
console.log(`Key saved to hidden_files/testnet-deployer.json (mode 0600).`);
