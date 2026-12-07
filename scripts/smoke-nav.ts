/**
 * Live check of the wired price surface (Chainlink NAV -> fixture fallback)
 * against Base mainnet. AAPL/MSFT/NVDA/AMZN/GOOGL/META/TSLA must come back
 * tagged source=chainlink; AMD (token exists, no NAV feed) must fall through
 * to source=fixture.
 *
 * Usage: npx tsx scripts/smoke-nav.ts
 */
import { createPriceProvider } from '../src/prices/index.js';

const provider = createPriceProvider('https://mainnet.base.org');
for (const symbol of ['AAPL', 'NVDA', 'TSLA', 'AMD']) {
  const q = await provider.getQuote(symbol);
  console.log(
    `${symbol.padEnd(6)} $${q.priceUsd.toFixed(2)} | source: ${q.source} | updatedAt: ${new Date(q.updatedAt * 1000).toISOString()}`,
  );
}
