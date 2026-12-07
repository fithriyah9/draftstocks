import { describe, it, expect } from 'vitest';
import { FixturePriceProvider } from '../src/prices/fixture.js';
import { ChainlinkPriceProvider, type RpcTransport } from '../src/prices/chainlink.js';
import { FallbackPriceProvider, snapshotPrices } from '../src/prices/index.js';
import type { PriceProvider } from '../src/prices/types.js';

const DAY = 86400;
const T0 = DAY * 20000; // an arbitrary fixed epoch-day boundary

describe('FixturePriceProvider', () => {
  it('is deterministic: same symbol and time give the same price', async () => {
    const p = new FixturePriceProvider({ now: () => T0 });
    const a = await p.getQuote('AAPL');
    const b = await p.getQuote('AAPL');
    expect(a.priceUsd).toBe(b.priceUsd);
    expect(a.source).toBe('fixture');
  });

  it('moves prices over time and keeps them positive and sane', async () => {
    const p = new FixturePriceProvider();
    const start = p.priceAt('NVDA', T0);
    const later = p.priceAt('NVDA', T0 + 30 * DAY);
    expect(start).toBeGreaterThan(0);
    expect(later).toBeGreaterThan(0);
    // 30 days of at most +/-3%/day cannot plausibly 10x or zero the price
    expect(later / start).toBeGreaterThan(0.3);
    expect(later / start).toBeLessThan(3);
    expect(later).not.toBe(start);
  });

  it('getQuotes returns a quote per symbol', async () => {
    const p = new FixturePriceProvider({ now: () => T0 });
    const quotes = await p.getQuotes(['AAPL', 'MSFT']);
    expect(quotes.size).toBe(2);
    expect(quotes.get('AAPL')?.symbol).toBe('AAPL');
  });

  it('snapshotPrices uses point-in-time prices', async () => {
    const p = new FixturePriceProvider();
    const snap = await snapshotPrices(p, ['AAPL'], T0);
    expect(snap.takenAt).toBe(T0);
    expect(snap.prices.AAPL).toBe(p.priceAt('AAPL', T0));
  });
});

// --- Chainlink provider against a mocked JSON-RPC transport ---

function word(n: bigint | number): string {
  return BigInt(n).toString(16).padStart(64, '0');
}

function mockTransport(opts: { answer: bigint; updatedAt: number; decimals?: number }): RpcTransport {
  return async (_url: string, payload: any) => {
    const data: string = payload.params[0].data;
    if (data.startsWith('0x313ce567')) return '0x' + word(opts.decimals ?? 8); // decimals()
    if (data.startsWith('0xfeaf968c')) {
      // latestRoundData(): roundId, answer, startedAt, updatedAt, answeredInRound
      return (
        '0x' +
        word(1) +
        word(opts.answer) +
        word(opts.updatedAt) +
        word(opts.updatedAt) +
        word(1)
      );
    }
    throw new Error(`unexpected call ${data}`);
  };
}

const FEED = '0x0000000000000000000000000000000000000001';

describe('ChainlinkPriceProvider (mock transport)', () => {
  it('decodes latestRoundData and scales by decimals', async () => {
    const now = 1_800_000_000;
    const provider = new ChainlinkPriceProvider({
      rpcUrl: 'https://example.invalid',
      feeds: { ETH: FEED },
      transport: mockTransport({ answer: 143_500_000_000n, updatedAt: now - 60 }),
      now: () => now,
    });
    const quote = await provider.getQuote('ETH');
    expect(quote.priceUsd).toBeCloseTo(1435, 8);
    expect(quote.source).toBe('chainlink');
    expect(quote.updatedAt).toBe(now - 60);
  });

  it('rejects stale answers', async () => {
    const now = 1_800_000_000;
    const provider = new ChainlinkPriceProvider({
      rpcUrl: 'https://example.invalid',
      feeds: { ETH: FEED },
      transport: mockTransport({ answer: 143_500_000_000n, updatedAt: now - 200_000 }),
      now: () => now,
      maxStalenessSec: 93_600,
    });
    await expect(provider.getQuote('ETH')).rejects.toThrow();
  });

  it('throws a clear error when no feed is configured for the symbol', async () => {
    const provider = new ChainlinkPriceProvider({
      rpcUrl: 'https://example.invalid',
      feeds: {},
      transport: mockTransport({ answer: 1n, updatedAt: 0 }),
    });
    await expect(provider.getQuote('AAPL')).rejects.toThrow(/AAPL/);
  });
});

describe('FallbackPriceProvider', () => {
  const failing: PriceProvider = {
    name: 'failing',
    async getQuote() {
      throw new Error('boom');
    },
    async getQuotes() {
      throw new Error('boom');
    },
  };

  it('falls through to the next provider and keeps its source tag', async () => {
    const fixture = new FixturePriceProvider({ now: () => T0 });
    const provider = new FallbackPriceProvider([failing, fixture]);
    const quote = await provider.getQuote('AAPL');
    expect(quote.source).toBe('fixture');
    expect(quote.priceUsd).toBeGreaterThan(0);
  });

  it('throws when every provider fails', async () => {
    const provider = new FallbackPriceProvider([failing, failing]);
    await expect(provider.getQuote('AAPL')).rejects.toThrow();
  });
});
