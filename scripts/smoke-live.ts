/**
 * Live smoke test for the Chainlink price reader against Base mainnet.
 *
 * Uses the ETH/USD feed ONLY as a mechanics check for the reader (address
 * confirmed on-chain: its description() returns "ETH / USD"; two independent
 * directories agree on the proxy address). The tokenized-stock NAV feeds live
 * in BASE_NAV_FEEDS (src/prices/chainlink.ts), verified on-chain 2026-12-08 —
 * see scripts/verify-nav-feeds.ts.
 *
 * Usage: npx tsx scripts/smoke-live.ts
 */
import { ChainlinkPriceProvider } from '../src/prices/chainlink.js';

const provider = new ChainlinkPriceProvider({
  rpcUrl: 'https://mainnet.base.org',
  feeds: { ETH: '0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70' },
  maxStalenessSec: 7 * 86400, // smoke only: tolerate market-closed gaps
});

const quote = await provider.getQuote('ETH');
console.log(
  `LIVE quote: ${quote.symbol} $${quote.priceUsd.toFixed(2)} | source: ${quote.source} | updatedAt: ${new Date(quote.updatedAt * 1000).toISOString()}`,
);
