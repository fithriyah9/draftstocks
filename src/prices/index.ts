import type { PriceSnapshot } from '../draft/types.js';
import type { PriceProvider, PriceQuote } from './types.js';

export type { PriceProvider, PriceQuote } from './types.js';
export {
  ChainlinkPriceProvider,
  defaultRpcTransport,
  BASE_NAV_FEEDS,
  BASE_NAV_MAX_STALENESS_SEC,
  type RpcTransport,
} from './chainlink.js';
export { FixturePriceProvider } from './fixture.js';

import { ChainlinkPriceProvider, BASE_NAV_FEEDS, BASE_NAV_MAX_STALENESS_SEC } from './chainlink.js';
import { FixturePriceProvider } from './fixture.js';

/**
 * The app's standard price surface: live Chainlink NAV feeds for the symbols
 * that have one, deterministic fixture prices for everything else (and as a
 * safety net if a feed read fails). Order matters: NAV first, fixture second.
 */
export function createPriceProvider(rpcUrl: string): FallbackPriceProvider {
  return new FallbackPriceProvider([
    new ChainlinkPriceProvider({
      rpcUrl,
      feeds: BASE_NAV_FEEDS,
      maxStalenessSec: BASE_NAV_MAX_STALENESS_SEC,
    }),
    new FixturePriceProvider(),
  ]);
}

export class FallbackPriceProvider implements PriceProvider {
  readonly name = 'fallback';
  private readonly providers: PriceProvider[];

  constructor(providers: PriceProvider[]) {
    this.providers = [...providers];
  }

  async getQuote(symbol: string): Promise<PriceQuote> {
    const failures: string[] = [];
    for (const provider of this.providers) {
      try {
        return await provider.getQuote(symbol);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        failures.push(`${provider.name}: ${message}`);
      }
    }
    const detail = failures.length > 0 ? failures.join('; ') : 'no providers configured';
    throw new Error(`All price providers failed for ${symbol} (${detail})`);
  }

  async getQuotes(symbols: string[]): Promise<Map<string, PriceQuote>> {
    const quotes = new Map<string, PriceQuote>();
    for (const symbol of symbols) {
      quotes.set(symbol, await this.getQuote(symbol));
    }
    return quotes;
  }
}

type HistoricalQuoteProvider = PriceProvider & {
  getQuoteAt(symbol: string, atSec: number): Promise<PriceQuote> | PriceQuote;
};

function hasGetQuoteAt(provider: PriceProvider): provider is HistoricalQuoteProvider {
  return (
    'getQuoteAt' in provider &&
    typeof (provider as { getQuoteAt?: unknown }).getQuoteAt === 'function'
  );
}

export async function snapshotPrices(
  provider: PriceProvider,
  symbols: string[],
  takenAt: number,
): Promise<PriceSnapshot> {
  const prices: Record<string, number> = {};
  const useGetQuoteAt = hasGetQuoteAt(provider);

  for (const symbol of symbols) {
    if (symbol in prices) {
      continue;
    }
    const quote = useGetQuoteAt
      ? await provider.getQuoteAt(symbol, takenAt)
      : await provider.getQuote(symbol);
    prices[symbol] = quote.priceUsd;
  }

  return { takenAt, prices };
}
