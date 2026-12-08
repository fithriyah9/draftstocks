/**
 * DraftRoom read client for the browser (and Node tests): raw JSON-RPC
 * eth_call only — no backend, no wallet, no dependencies.
 *
 * Function selectors were taken from the compiled artifact
 * (contracts/DraftRoom.artifact.json, solc 0.8.39) on 2026-12-08:
 *   getLeague 0x45516aaa, getTeams 0xf6c8d8de, getPicks 0x4baa9324,
 *   currentTurn 0x18bc9ed6, snapshotPrices 0xef5b8220, leagueCount 0x88ec916c
 * Selectors depend only on the function signatures; if the contract's
 * signatures change, regenerate them from the new artifact.
 */

const SEL = {
  leagueCount: '0x88ec916c',
  getLeague: '0x45516aaa',
  getTeams: '0xf6c8d8de',
  getPicks: '0x4baa9324',
  currentTurn: '0x18bc9ed6',
  snapshotPrices: '0xef5b8220',
};

const STATUS_BY_INDEX = ['forming', 'drafting', 'awaitingLock', 'locked', 'settled'];

function word(value) {
  return BigInt(value).toString(16).padStart(64, '0');
}

function bytes32FromSymbol(symbol) {
  const bytes = new TextEncoder().encode(symbol);
  if (bytes.length > 31) throw new Error(`symbol too long: ${symbol}`);
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return '0x' + hex.padEnd(64, '0');
}

function symbolFromBytes32(hex) {
  const bytes = [];
  for (let i = 2; i < hex.length; i += 2) {
    const b = parseInt(hex.slice(i, i + 2), 16);
    if (b === 0) break;
    bytes.push(b);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function wordAt(hex, index) {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  return BigInt('0x' + clean.slice(index * 64, index * 64 + 64));
}

function wordHexAt(hex, index) {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  return '0x' + clean.slice(index * 64, index * 64 + 64);
}

function decodeStringAt(hex, byteOffset) {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  const wordIndex = byteOffset / 32;
  const len = Number(wordAt(hex, wordIndex));
  const dataStart = (wordIndex + 1) * 64;
  const bytes = [];
  for (let i = 0; i < len; i++) {
    bytes.push(parseInt(clean.slice(dataStart + i * 2, dataStart + i * 2 + 2), 16));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function decodeUintArrayAt(hex, byteOffset) {
  const start = byteOffset / 32;
  const len = Number(wordAt(hex, start));
  const out = [];
  for (let i = 0; i < len; i++) out.push(wordAt(hex, start + 1 + i));
  return out;
}

function decodeBytes32ArrayAt(hex, byteOffset) {
  const start = byteOffset / 32;
  const len = Number(wordAt(hex, start));
  const out = [];
  for (let i = 0; i < len; i++) out.push(wordHexAt(hex, start + 1 + i));
  return out;
}

function decodeAddressArrayAt(hex, byteOffset) {
  return decodeUintArrayAt(hex, byteOffset).map(
    (v) => '0x' + v.toString(16).padStart(64, '0').slice(24),
  );
}

function decodeStringArrayAt(hex, byteOffset) {
  const start = byteOffset / 32;
  const len = Number(wordAt(hex, start));
  const out = [];
  for (let i = 0; i < len; i++) {
    const rel = Number(wordAt(hex, start + 1 + i));
    // Element offsets are relative to the start of the offsets block, i.e.
    // the word right after the array length word (verified against raw
    // getTeams output, 2026-12-08).
    out.push(decodeStringAt(hex, byteOffset + 32 + rel));
  }
  return out;
}

export async function ethCall(rpcUrl, to, data) {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_call',
      params: [{ to, data }, 'latest'],
    }),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`RPC error: ${body.error.message ?? JSON.stringify(body.error)}`);
  return body.result;
}

export class DraftRoomReader {
  constructor(rpcUrl, contractAddress) {
    this.rpcUrl = rpcUrl;
    this.contractAddress = contractAddress;
  }

  async leagueCount() {
    const out = await ethCall(this.rpcUrl, this.contractAddress, SEL.leagueCount);
    return Number(wordAt(out, 0));
  }

  async getLeague(leagueId) {
    const out = await ethCall(
      this.rpcUrl,
      this.contractAddress,
      SEL.getLeague + word(leagueId),
    );
    return {
      name: decodeStringAt(out, Number(wordAt(out, 0))),
      commissioner: '0x' + wordAt(out, 1).toString(16).padStart(64, '0').slice(24),
      rosterSize: Number(wordAt(out, 2)),
      maxTeams: Number(wordAt(out, 3)),
      status: STATUS_BY_INDEX[Number(wordAt(out, 4))] ?? 'unknown',
      teamCount: Number(wordAt(out, 5)),
      pickCount: Number(wordAt(out, 6)),
      lockTakenAt: Number(wordAt(out, 7)),
      finalTakenAt: Number(wordAt(out, 8)),
    };
  }

  async getTeams(leagueId) {
    const out = await ethCall(
      this.rpcUrl,
      this.contractAddress,
      SEL.getTeams + word(leagueId),
    );
    const owners = decodeAddressArrayAt(out, Number(wordAt(out, 0)));
    const names = decodeStringArrayAt(out, Number(wordAt(out, 1)));
    return owners.map((owner, i) => ({ owner, name: names[i] }));
  }

  async getPicks(leagueId) {
    const out = await ethCall(
      this.rpcUrl,
      this.contractAddress,
      SEL.getPicks + word(leagueId),
    );
    const teamIndexes = decodeUintArrayAt(out, Number(wordAt(out, 0)));
    const symbols = decodeBytes32ArrayAt(out, Number(wordAt(out, 1)));
    const rounds = decodeUintArrayAt(out, Number(wordAt(out, 2)));
    return teamIndexes.map((teamIndex, i) => ({
      overall: i + 1,
      round: Number(rounds[i]),
      teamIndex: Number(teamIndex),
      symbol: symbolFromBytes32(symbols[i]),
    }));
  }

  async currentTurn(leagueId) {
    const out = await ethCall(
      this.rpcUrl,
      this.contractAddress,
      SEL.currentTurn + word(leagueId),
    );
    const teamIndex = wordAt(out, 0);
    return {
      teamIndex: teamIndex === 2n ** 256n - 1n ? null : Number(teamIndex),
      round: Number(wordAt(out, 1)),
    };
  }

  async snapshotPrices(leagueId, isFinal, symbols) {
    const data =
      SEL.snapshotPrices +
      word(leagueId) +
      word(isFinal ? 1 : 0) +
      word(96) +
      word(symbols.length) +
      symbols.map((s) => bytes32FromSymbol(s).slice(2)).join('');
    const out = await ethCall(this.rpcUrl, this.contractAddress, data);
    const raw = decodeUintArrayAt(out, Number(wordAt(out, 0)));
    const prices = {};
    symbols.forEach((s, i) => {
      prices[s] = Number(raw[i]) / 1e8;
    });
    return prices;
  }

  /**
   * Rebuild the shared League shape (src/draft/types.ts) purely from chain
   * reads, so the exact same scoring code that the tests exercise can score
   * an on-chain league in the browser.
   */
  async leagueFromChain(leagueId) {
    const [info, teams, picks] = await Promise.all([
      this.getLeague(leagueId),
      this.getTeams(leagueId),
      this.getPicks(leagueId),
    ]);
    const league = {
      id: String(leagueId),
      name: info.name,
      status: info.status,
      rosterSize: info.rosterSize,
      maxTeams: info.maxTeams,
      teams: teams.map((t, i) => ({ id: String(i), name: t.name, owner: t.owner })),
      picks: picks.map((p) => ({
        overall: p.overall,
        round: p.round,
        teamId: String(p.teamIndex),
        symbol: p.symbol,
      })),
    };
    const drafted = [...new Set(picks.map((p) => p.symbol))];
    if (info.lockTakenAt > 0 && drafted.length > 0) {
      league.lockSnapshot = {
        takenAt: info.lockTakenAt,
        prices: await this.snapshotPrices(leagueId, false, drafted),
      };
    }
    if (info.finalTakenAt > 0 && drafted.length > 0) {
      league.finalSnapshot = {
        takenAt: info.finalTakenAt,
        prices: await this.snapshotPrices(leagueId, true, drafted),
      };
    }
    return league;
  }
}

export { bytes32FromSymbol, symbolFromBytes32 };
