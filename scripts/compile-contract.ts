/**
 * Compile contracts/DraftRoom.sol with solc-js and write the artifact
 * (ABI + bytecode) to contracts/DraftRoom.artifact.json. No foundry/hardhat
 * in this environment; solc-js is the whole toolchain.
 *
 * Usage: npx tsx scripts/compile-contract.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// solc ships no bundled TypeScript types in this install
import solc from 'solc';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, 'contracts', 'DraftRoom.sol');
const artifactPath = join(root, 'contracts', 'DraftRoom.artifact.json');

const input = {
  language: 'Solidity',
  sources: { 'DraftRoom.sol': { content: readFileSync(sourcePath, 'utf8') } },
  settings: {
    // Pin the target to Paris: solc 0.8.39's Cancun output uses MCOPY in
    // string-copy paths, which this environment's ganache EVM build rejects
    // with "invalid opcode" (verified by minimal repro, 2026-12-08). Paris
    // bytecode runs on every chain we target, and the contract needs no
    // Cancun-era features.
    evmVersion: 'paris',
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors ?? []).filter(
  (e: { severity: string }) => e.severity === 'error',
);
if (errors.length > 0) {
  for (const e of output.errors) console.error(e.formattedMessage);
  process.exit(1);
}
for (const e of output.errors ?? []) {
  if (e.severity === 'warning') console.warn(e.formattedMessage);
}

const contract = output.contracts['DraftRoom.sol']['DraftRoom'];
const artifact = {
  contractName: 'DraftRoom',
  solcVersion: solc.version(),
  abi: contract.abi,
  bytecode: '0x' + contract.evm.bytecode.object,
};
writeFileSync(artifactPath, JSON.stringify(artifact, null, 2));
console.log(
  `Compiled DraftRoom with solc ${solc.version()} -> contracts/DraftRoom.artifact.json (bytecode ${artifact.bytecode.length / 2 - 1} bytes, ${artifact.abi.length} ABI entries)`,
);
