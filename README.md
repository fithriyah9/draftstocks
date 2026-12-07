# DraftStocks

DraftStocks is a snake-draft fantasy league game over Coinbase tokenized stocks on Base.

> **Simulation Only — No Trading:** DraftStocks is strictly a fantasy game and simulation powered by read-only price data. No trading, order execution, brokerage, custody, or token exchange of any kind is offered to anyone.

## Module Map

- `src/universe.ts` — Seed universe of 20 large-cap US stock symbols (`STOCK_UNIVERSE`) and `isKnownSymbol`.
- `src/prices/types.ts` — Core read-only quote interfaces (`PriceQuote`, `PriceProvider`).
- `src/prices/chainlink.ts` — Dependency-free JSON-RPC (`eth_call`) `ChainlinkPriceProvider` for Base Chainlink NAV feeds (`decimals()` caching, `latestRoundData()` ABI decoding, staleness checks) and intentionally empty `BASE_NAV_FEEDS` placeholder map (must be populated from Chainlink's official Base feed directory and verified on-chain).
- `src/prices/fixture.ts` — Deterministic `FixturePriceProvider` using FNV-1a hashed daily returns (`[-3%, +3%]`) for local development, tests, and simulations.
- `src/prices/index.ts` — `FallbackPriceProvider`, `snapshotPrices` helper, and barrel re-exports for price providers and types.
- `src/draft/types.ts` — League lifecycle domain types (`LeagueStatus`, `Team`, `Pick`, `PriceSnapshot`, `League`).
- `src/draft/snake.ts` — Snake-draft turn calculation (`snakeTeamIndex`, `draftOrder`).
- `src/draft/engine.ts` — Stateful `DraftEngine` managing league creation, team registration, snake drafting, lock price snapshots, and final settlement.
- `src/draft/scoring.ts` — Equal-weight portfolio return calculation and leaderboard ranking (`scoreLeague`).

## Development Commands

```bash
# Typecheck all TypeScript sources (strict ESM / NodeNext)
npm run typecheck

# Run unit tests with Vitest
npm test

# Run a full end-to-end league simulation (upcoming script)
npm run simulate
```

## Day-1 Status

- **Implemented:** Zero-dependency TypeScript core library covering the 20-stock universe, Chainlink + deterministic fixture + fallback read-only price providers, snake-draft ordering, full league state-machine engine (`forming` → `drafting` → `awaitingLock` → `locked` → `settled`), and equal-weight portfolio scoring.
- **Pending:** Unit test suite (`test/`), end-to-end CLI simulation script (`scripts/simulate.ts`), and verified on-chain Base Chainlink NAV feed addresses in `BASE_NAV_FEEDS`.
