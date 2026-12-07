/**
 * Day-2 verification: Coinbase tokenized-stock Chainlink NAV feeds on Base.
 *
 * Directory source (official): Coinbase Tokenized Stocks API, documented at
 * docs.base.org — GET /v1/tokenized-stocks (token list) joined with
 * GET /v1/tokenized-stocks/nav-feeds (token -> NAV feed) on contract address.
 * Addresses from the API are NEVER trusted blindly: each candidate feed is
 * confirmed on-chain through this repo's own JSON-RPC transport —
 * description() must name the expected symbol, decimals() is read, and
 * latestRoundData() must return a positive answer whose price is plausible
 * against the API's nav_price for the same token.
 *
 * Usage: npx tsx scripts/verify-nav-feeds.ts
 */
import { defaultRpcTransport } from '../src/prices/chainlink.js';
import { STOCK_UNIVERSE } from '../src/universe.js';

const RPC_URL = 'https://mainnet.base.org';
const API = 'https://api.coinbase.com/v1/tokenized-stocks';

const DESCRIPTION_SELECTOR = '0x7284e416';
const DECIMALS_SELECTOR = '0x313ce567';
const LATEST_ROUND_DATA_SELECTOR = '0xfeaf968c';

interface TokenRecord {
  contract_address: string;
  symbol: string;
  nav_price?: number;
  nav_price_updated_at?: string;
}

async function fetchJson(url: string): Promise<any> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchAllTokens(): Promise<TokenRecord[]> {
  const tokens: TokenRecord[] = [];
  let url: string | null = `${API}?include_zero_supply=false`;
  while (url) {
    const page = await fetchJson(url);
    tokens.push(...(page.tokens as TokenRecord[]));
    const npt = page.next_page_token as string | undefined;
    url = npt ? `${API}?include_zero_supply=false&page_token=${npt}` : null;
  }
  return tokens;
}

async function ethCall(to: string, data: string): Promise<string> {
  const result = await defaultRpcTransport(RPC_URL, {
    jsonrpc: '2.0',
    id: 1,
    method: 'eth_call',
    params: [{ to, data }, 'latest'],
  });
  if (typeof result !== 'string') throw new Error(`eth_call ${data} -> non-string`);
  return result;
}

function decodeString(hex: string): string {
  const clean = hex.slice(2);
  const len = Number(BigInt('0x' + clean.slice(64, 128)));
  const bytes: number[] = [];
  for (let i = 0; i < len; i++) {
    bytes.push(parseInt(clean.slice(128 + i * 2, 128 + i * 2 + 2), 16));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function decodeUint(hex: string): bigint {
  return BigInt('0x' + hex.slice(2).slice(0, 64));
}

function decodeInt256(wordHex: string): bigint {
  const u = BigInt('0x' + wordHex);
  return u >= 1n << 255n ? u - (1n << 256n) : u;
}

const tokens = await fetchAllTokens();
const navFeeds = (await fetchJson(`${API}/nav-feeds`)).nav_feeds as {
  contract_address: string;
  nav_feed_address: string;
}[];
const feedByContract = new Map(
  navFeeds.map((e) => [e.contract_address.toLowerCase(), e.nav_feed_address]),
);
const tokenByBaseSymbol = new Map<string, TokenRecord>();
for (const t of tokens) {
  const base = t.symbol.endsWith('c') ? t.symbol.slice(0, -1) : t.symbol;
  tokenByBaseSymbol.set(base, t);
}

console.log(
  `Directory: ${tokens.length} tokens, ${navFeeds.length} NAV feeds (Coinbase Tokenized Stocks API, ${new Date().toISOString()})\n`,
);

let failures = 0;
const verified: Record<string, string> = {};

for (const { symbol } of STOCK_UNIVERSE) {
  const token = tokenByBaseSymbol.get(symbol);
  if (!token) {
    console.log(`${symbol.padEnd(6)} NO TOKEN in Coinbase directory`);
    continue;
  }
  const feed = feedByContract.get(token.contract_address.toLowerCase());
  if (!feed) {
    console.log(`${symbol.padEnd(6)} token exists, NO NAV feed configured`);
    continue;
  }
  try {
    const description = decodeString(await ethCall(feed, DESCRIPTION_SELECTOR));
    const decimals = Number(decodeUint(await ethCall(feed, DECIMALS_SELECTOR)));
    const round = await ethCall(feed, LATEST_ROUND_DATA_SELECTOR);
    const words = round.slice(2);
    const answer = decodeInt256(words.slice(64, 128));
    const updatedAt = Number(BigInt('0x' + words.slice(192, 256)));
    const price = Number(answer) / 10 ** decimals;
    const apiPrice = token.nav_price ?? NaN;
    const driftPct =
      Number.isFinite(apiPrice) && apiPrice > 0
        ? Math.abs(price - apiPrice) / apiPrice * 100
        : NaN;
    const descOk =
      description.toUpperCase().includes(symbol) ||
      description.toUpperCase().includes(token.symbol.toUpperCase());
    const ok = descOk && answer > 0n && Number.isFinite(driftPct) && driftPct < 1;
    if (!ok) failures++;
    if (ok) verified[symbol] = feed;
    console.log(
      `${symbol.padEnd(6)} feed=${feed}\n` +
        `       description="${description}" decimals=${decimals} price=$${price.toFixed(4)} ` +
        `apiNav=$${Number.isFinite(apiPrice) ? apiPrice.toFixed(4) : 'n/a'} drift=${Number.isFinite(driftPct) ? driftPct.toFixed(3) + '%' : 'n/a'} ` +
        `updatedAt=${new Date(updatedAt * 1000).toISOString()} -> ${ok ? 'VERIFIED' : 'CHECK FAILED'}`,
    );
  } catch (err) {
    failures++;
    console.log(`${symbol.padEnd(6)} feed=${feed} -> ERROR ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log('\nVerified BASE_NAV_FEEDS entries:');
console.log(JSON.stringify(verified, null, 2));
if (failures > 0) {
  console.error(`\n${failures} verification failure(s)`);
  process.exit(1);
}
console.log('\nAll directory-listed universe feeds verified on-chain.');
