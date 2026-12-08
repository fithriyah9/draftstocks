export { ChainlinkPriceProvider, defaultRpcTransport, BASE_NAV_FEEDS, BASE_NAV_MAX_STALENESS_SEC, } from './chainlink.js';
export { FixturePriceProvider } from './fixture.js';
import { ChainlinkPriceProvider, BASE_NAV_FEEDS, BASE_NAV_MAX_STALENESS_SEC } from './chainlink.js';
import { FixturePriceProvider } from './fixture.js';
/**
 * The app's standard price surface: live Chainlink NAV feeds for the symbols
 * that have one, deterministic fixture prices for everything else (and as a
 * safety net if a feed read fails). Order matters: NAV first, fixture second.
 */
export function createPriceProvider(rpcUrl) {
    return new FallbackPriceProvider([
        new ChainlinkPriceProvider({
            rpcUrl,
            feeds: BASE_NAV_FEEDS,
            maxStalenessSec: BASE_NAV_MAX_STALENESS_SEC,
        }),
        new FixturePriceProvider(),
    ]);
}
export class FallbackPriceProvider {
    name = 'fallback';
    providers;
    constructor(providers) {
        this.providers = [...providers];
    }
    async getQuote(symbol) {
        const failures = [];
        for (const provider of this.providers) {
            try {
                return await provider.getQuote(symbol);
            }
            catch (err) {
                const message = err instanceof Error ? err.message : String(err);
                failures.push(`${provider.name}: ${message}`);
            }
        }
        const detail = failures.length > 0 ? failures.join('; ') : 'no providers configured';
        throw new Error(`All price providers failed for ${symbol} (${detail})`);
    }
    async getQuotes(symbols) {
        const quotes = new Map();
        for (const symbol of symbols) {
            quotes.set(symbol, await this.getQuote(symbol));
        }
        return quotes;
    }
}
function hasGetQuoteAt(provider) {
    return ('getQuoteAt' in provider &&
        typeof provider.getQuoteAt === 'function');
}
export async function snapshotPrices(provider, symbols, takenAt) {
    const prices = {};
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
