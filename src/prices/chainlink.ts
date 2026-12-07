import type { PriceProvider, PriceQuote } from './types.js';

export type RpcTransport = (rpcUrl: string, payload: unknown) => Promise<any>;

export const defaultRpcTransport: RpcTransport = async (rpcUrl, payload) => {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (res.ok === false) {
    throw new Error(`JSON-RPC HTTP error ${res.status}: ${res.statusText}`);
  }

  const body = (await res.json()) as {
    result?: unknown;
    error?: { code?: number; message?: string } | unknown;
  };

  if (body && typeof body === 'object' && 'error' in body && body.error != null) {
    if (
      typeof body.error === 'object' &&
      'message' in body.error &&
      typeof (body.error as { message?: unknown }).message === 'string'
    ) {
      const errObj = body.error as { code?: number; message: string };
      const codeSuffix = typeof errObj.code === 'number' ? ` (${errObj.code})` : '';
      throw new Error(`JSON-RPC error${codeSuffix}: ${errObj.message}`);
    }
    throw new Error(`JSON-RPC error: ${JSON.stringify(body.error)}`);
  }

  return body.result;
};

/**
 * Feed addresses for Coinbase tokenized-stock Chainlink NAV feeds on Base.
 *
 * Source (official directory only): Coinbase Tokenized Stocks API
 * (api.coinbase.com/v1/tokenized-stocks + /nav-feeds), documented at
 * docs.base.org. Every address below was confirmed on-chain on 2026-12-08 via
 * scripts/verify-nav-feeds.ts: description() returns "Coinbase <SYMBOL>",
 * decimals() = 8, and latestRoundData() matched the API's nav_price exactly.
 * Symbols not listed here have no NAV feed in the directory (their tokens
 * either don't exist yet or have no feed configured) — never guess addresses.
 */
export const BASE_NAV_FEEDS: Record<string, string> = {
  AAPL: '0x787f13dEa48Db0897CbCDD985de77809D837F988',
  MSFT: '0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c',
  NVDA: '0x04689a41629776563E6822F76f2e57D148d28513',
  AMZN: '0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295',
  GOOGL: '0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2',
  META: '0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D',
  TSLA: '0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4',
};

/**
 * NAV feeds run 24/5 and hold the last close over weekends and holidays, so a
 * Friday-close -> Monday-open gap (~72h, more over long holiday weekends) is
 * normal, healthy data — not staleness. 5 days covers those gaps while still
 * rejecting genuinely dead feeds.
 */
export const BASE_NAV_MAX_STALENESS_SEC = 5 * 86400;

const DECIMALS_SELECTOR = '0x313ce567';
const LATEST_ROUND_DATA_SELECTOR = '0xfeaf968c';
const DEFAULT_MAX_STALENESS_SEC = 93600;

const TWO_POW_255 = 1n << 255n;
const TWO_POW_256 = 1n << 256n;

function decodeUint(hexData: unknown, label: string): bigint {
  if (typeof hexData !== 'string') {
    throw new Error(`Invalid ${label} response: expected hex string`);
  }
  const clean =
    hexData.startsWith('0x') || hexData.startsWith('0X') ? hexData.slice(2) : hexData;
  if (clean.length === 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error(`Invalid ${label} response: malformed hex "${hexData}"`);
  }
  return BigInt('0x' + clean);
}

function decodeInt256Word(wordHex: string): bigint {
  const unsigned = BigInt('0x' + wordHex);
  return unsigned >= TWO_POW_255 ? unsigned - TWO_POW_256 : unsigned;
}

function decodeLatestRoundData(hexData: unknown): {
  roundId: bigint;
  answer: bigint;
  startedAt: bigint;
  updatedAt: number;
  answeredInRound: bigint;
} {
  if (typeof hexData !== 'string') {
    throw new Error('Invalid latestRoundData() response: expected hex string');
  }
  const clean =
    hexData.startsWith('0x') || hexData.startsWith('0X') ? hexData.slice(2) : hexData;
  if (clean.length < 320 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid latestRoundData() response: expected 5 ABI words');
  }
  const roundId = BigInt('0x' + clean.slice(0, 64));
  const answer = decodeInt256Word(clean.slice(64, 128));
  const startedAt = BigInt('0x' + clean.slice(128, 192));
  const updatedAt = Number(BigInt('0x' + clean.slice(192, 256)));
  const answeredInRound = BigInt('0x' + clean.slice(256, 320));
  return { roundId, answer, startedAt, updatedAt, answeredInRound };
}

export class ChainlinkPriceProvider implements PriceProvider {
  readonly name = 'chainlink';

  private readonly rpcUrl: string;
  private readonly feeds: Record<string, string>;
  private readonly transport: RpcTransport;
  private readonly maxStalenessSec: number;
  private readonly now: () => number;
  private readonly decimalsCache = new Map<string, number>();

  constructor(opts: {
    rpcUrl: string;
    feeds: Record<string, string>;
    transport?: RpcTransport;
    maxStalenessSec?: number;
    now?: () => number;
  }) {
    this.rpcUrl = opts.rpcUrl;
    this.feeds = { ...opts.feeds };
    this.transport = opts.transport ?? defaultRpcTransport;
    this.maxStalenessSec = opts.maxStalenessSec ?? DEFAULT_MAX_STALENESS_SEC;
    this.now = opts.now ?? (() => Math.floor(Date.now() / 1000));
  }

  private async ethCall(feed: string, selector: string): Promise<unknown> {
    return this.transport(this.rpcUrl, {
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_call',
      params: [{ to: feed, data: selector }, 'latest'],
    });
  }

  private async getDecimals(feed: string): Promise<number> {
    const cached = this.decimalsCache.get(feed);
    if (cached !== undefined) {
      return cached;
    }
    const raw = await this.ethCall(feed, DECIMALS_SELECTOR);
    const decimals = Number(decodeUint(raw, 'decimals()'));
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 77) {
      throw new Error(`Invalid decimals value ${decimals} from feed ${feed}`);
    }
    this.decimalsCache.set(feed, decimals);
    return decimals;
  }

  async getQuote(symbol: string): Promise<PriceQuote> {
    const feed = this.feeds[symbol];
    if (!feed) {
      throw new Error(`No Chainlink feed configured for ${symbol}`);
    }

    const decimals = await this.getDecimals(feed);
    const rawRound = await this.ethCall(feed, LATEST_ROUND_DATA_SELECTOR);
    const { answer, updatedAt } = decodeLatestRoundData(rawRound);

    if (answer <= 0n) {
      throw new Error(`Invalid Chainlink answer for ${symbol}: ${answer.toString()}`);
    }

    const ageSec = this.now() - updatedAt;
    if (ageSec > this.maxStalenessSec) {
      throw new Error(
        `Stale Chainlink quote for ${symbol}: age ${ageSec}s exceeds max ${this.maxStalenessSec}s`,
      );
    }

    const scale = 10 ** decimals;
    const priceUsd =
      answer <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(answer) / scale
        : Number(answer / 10n ** BigInt(decimals)) +
          Number(answer % 10n ** BigInt(decimals)) / scale;

    return {
      symbol,
      priceUsd,
      updatedAt,
      source: 'chainlink',
    };
  }

  async getQuotes(symbols: string[]): Promise<Map<string, PriceQuote>> {
    const quotes = new Map<string, PriceQuote>();
    for (const symbol of symbols) {
      quotes.set(symbol, await this.getQuote(symbol));
    }
    return quotes;
  }
}
