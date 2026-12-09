# DraftStocks

**A snake-draft fantasy league over Coinbase tokenized stocks on Base.**

Built for the **Base Builder Quest — "Stocks Maxxing Season"**, Track 3:
*Programmable Stock Markets* (custom portfolios).

- **Play it in the browser (no install, no wallet):**
  https://fithriyah9.github.io/draftstocks/
- **What it is:** a commissioner creates a league, teams snake-draft
  tokenized stocks, portfolios lock at a Chainlink NAV snapshot, and a
  final snapshot settles the league. The leaderboard is computed
  client-side from public data — anyone can recompute it. No keeper,
  no backend, no server to trust.

> **Simulation Only — No Trading:** DraftStocks is strictly a fantasy
> game and simulation powered by read-only price data. No trading, order
> execution, brokerage, custody, or token exchange of any kind is
> offered to anyone. The on-chain contract holds no funds and moves
> no assets.

![Live prices panel](screenshots/app-prices.png)
![Demo league leaderboard](screenshots/app-demo-league.png)

## How the draft works

1. A commissioner creates a league in the `DraftRoom` contract
   (Base Sepolia) and teams join — one team per address.
2. Teams snake-draft stocks (1→N, then N→1). Each symbol can be owned
   by only one team per league, and the contract itself enforces whose
   turn it is (`currentTurn`), so the draft order cannot be gamed.
3. When the draft completes, the commissioner posts a **lock snapshot**
   of Chainlink NAV prices (scaled 1e8) to the contract; a **final
   snapshot** later settles the league. The contract requires every
   drafted symbol to be priced exactly once, at a positive price.
4. Scoring is **equal-weight average return per pick**, computed
   client-side from the two posted snapshots with `scoreLeague` — the
   same code the tests, the simulation, and the web app all run.

Prices come from Chainlink NAV feeds for Coinbase tokenized stocks on
Base mainnet, read directly in the browser. Feed addresses were taken
from the official Coinbase Tokenized Stocks API directory and
**verified on-chain** (`description()` = "Coinbase \<SYMBOL\>",
`decimals()` = 8, `latestRoundData()` matching the directory's NAV at
0.000% drift) on 2026-12-08 — re-run it yourself with
`scripts/verify-nav-feeds.ts`. Only 7 of the 20 universe symbols have a
NAV feed today (AAPL, MSFT, NVDA, AMZN, GOOGL, META, TSLA); the rest
fall back to deterministic fixture prices, and every quote is tagged
with its source so nothing is ever passed off as live data.

## On-chain proof (Day 2, 2026-12-08)

The full contract lifecycle is exercised end-to-end in
`test/contract.test.ts` on a local EVM chain (ganache; identical EVM
semantics for this contract — no precompiles, no fork-state
dependencies):

- deploy `DraftRoom` → create league → 3 teams join
- revert probes all reject as designed: duplicate join,
  non-commissioner start, out-of-turn pick, duplicate symbol pick,
  incomplete snapshot
- snake draft completes with the on-chain pick order cross-checked
  against the TypeScript `draftOrder` implementation pick-for-pick
- lock snapshot → final snapshot → league rebuilt **purely from chain
  reads** → `scoreLeague` leaderboard matches the hand-computed
  expectation exactly (Alpha +15.00%, Bravo 0.00%, Charlie −5.00%)
- the browser read path (`test/webclient.test.ts`) reads the same
  settled league back through the dependency-free `DraftRoomReader`
  (raw `eth_call`, hand-rolled ABI codec) and scores it identically
  to the ethers path

Verified NAV feeds (Base mainnet, 2026-12-08):

| Symbol | Feed address | NAV at verify (USD) |
|---|---|---|
| AAPL | 0x787f13dEa48Db0897CbCDD985de77809D837F988 | 347.8740 |
| MSFT | 0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c | 452.9568 |
| NVDA | 0x04689a41629776563E6822F76f2e57D148d28513 | 129.2320 |
| AMZN | 0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295 | 254.3201 |
| GOOGL | 0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2 | 289.2103 |
| META | 0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D | 653.1484 |
| TSLA | 0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4 | 366.7850 |

**Deployed on Base Sepolia (2026-12-09).** DraftRoom is live at
[`0x3c8B7b8F0E38e71d15fFbf1E3bB9B650611B7130`](https://sepolia.basescan.org/address/0x3c8B7b8F0E38e71d15fFbf1E3bB9B650611B7130)
(deploy tx
[`0xd30d9d80…cbc0b`](https://sepolia.basescan.org/tx/0xd30d9d806582314c98d1664fd902d4f11a41b3c0f518e02b44729a3dd16cbc0b)),
funded by a public testnet faucet drip to a testnet-only deployer —
zero capital, as the quest judges testnet work no less favorably.
League 0, the "DraftStocks Sepolia Smoke League" (roster 2, up to 4
teams), was created in the same run
([tx](https://sepolia.basescan.org/tx/0x3a60d5c542dd688bbc405466cb1a1ab4903ef091b74a080c9ba8784697018ee3)).
The web app's on-chain viewer is prefilled with this contract and
reads any league via `?contract=&league=&rpc=` URL parameters.

## Run it locally

```bash
npm install
npm test                 # full suite — 30/30 passing (see below)
npm run typecheck        # strict TypeScript, clean
npm run simulate         # end-to-end league simulation on fixture prices
npm run build:web        # compile src/ into web/lib for the static app
python3 -m http.server -d web 8000   # then open http://localhost:8000
```

More scripts:

```bash
npx tsx scripts/verify-nav-feeds.ts   # re-verify NAV feeds vs the official directory + chain
npx tsx scripts/smoke-nav.ts          # live check of the wired price surface (NAV -> fixture)
npx tsx scripts/compile-contract.ts   # recompile DraftRoom.sol -> contracts/DraftRoom.artifact.json
npx tsx scripts/e2e-contract.ts deploy-sepolia  # deploy to Base Sepolia (needs a funded testnet deployer)
```

**Test results (2026-12-09): 30/30 tests pass** across 6 files —
price providers and fallback, snake-draft engine, scoring, the
DraftRoom contract lifecycle on a local chain, and the browser chain
read path. Typecheck is clean and the end-to-end simulation is green.

## Module map

- `src/universe.ts` — Seed universe of 20 large-cap US stock symbols (`STOCK_UNIVERSE`) and `isKnownSymbol`.
- `src/prices/types.ts` — Core read-only quote interfaces (`PriceQuote`, `PriceProvider`).
- `src/prices/chainlink.ts` — Dependency-free JSON-RPC (`eth_call`) `ChainlinkPriceProvider`; `BASE_NAV_FEEDS` (7 on-chain-verified NAV feeds) and `BASE_NAV_MAX_STALENESS_SEC` (5 days — NAV feeds run 24/5 and hold the last close over weekends, so multi-day gaps are healthy data).
- `src/prices/fixture.ts` — Deterministic `FixturePriceProvider` using FNV-1a hashed daily returns (`[-3%, +3%]`) for local development, tests, and simulations.
- `src/prices/index.ts` — `FallbackPriceProvider`, `createPriceProvider` (Chainlink NAV → fixture, the app's standard surface), `snapshotPrices`.
- `src/draft/types.ts` — League lifecycle domain types (`LeagueStatus`, `Team`, `Pick`, `PriceSnapshot`, `League`).
- `src/draft/snake.ts` — Snake-draft turn calculation (`snakeTeamIndex`, `draftOrder`).
- `src/draft/engine.ts` — Stateful `DraftEngine` managing league creation, team registration, snake drafting, lock price snapshots, and final settlement.
- `src/draft/scoring.ts` — Equal-weight portfolio return calculation and leaderboard ranking (`scoreLeague`).
- `contracts/DraftRoom.sol` — On-chain draft room: league creation, team joins, snake-draft picks with on-chain turn enforcement, lock/final snapshot posting with completeness checks, and view functions for browser reads. Compiled artifact: `contracts/DraftRoom.artifact.json`.
- `web/` — Static web app (no backend): live NAV prices, an in-browser demo league, and an on-chain league viewer that reads DraftRoom via `web/chain-client.js` (raw `eth_call`, hand-rolled ABI codec) and scores with the same `scoreLeague`. `web/lib/` is the compiled `src/` library (`npm run build:web`).

## Toolchain notes

This environment has no foundry/hardhat: solc-js compiles the contract,
ethers v6 drives tests/deployment, ganache provides local chains. The
contract is compiled with `evmVersion: 'paris'` — solc 0.8.39's Cancun
output uses MCOPY in string-copy paths, which this environment's
ganache EVM rejects with "invalid opcode" (minimal-repro verified);
Paris bytecode runs everywhere we target.

## Status

- **Day 1 (2026-12-08):** core library — universe, price providers, draft engine, scoring; 28 tests; live Chainlink reader smoke-verified.
- **Day 2 (2026-12-08):** NAV feeds verified + wired with fallback; DraftRoom contract written, compiled, and lifecycle-tested on a local chain (deploy → draft → snapshots → client-side scoring from chain reads); browser read path tested against the same deployment; static web app built and served-tested.
- **Day 3 (2026-12-09):** web library rebuilt fresh, full suite re-run green (30/30), screenshots captured from the served app, README brought to submission quality, demo script + build-in-public thread drafted. Remaining: the X demo post and the official submission form before the Dec 12, 23:59 UTC deadline.
- **Day 3, later (2026-12-09):** DraftRoom **deployed to real Base Sepolia** (address + tx links in On-chain proof above), smoke league created on-chain, full suite re-verified fresh (30/30 + typecheck + simulation), web app prefilled with the deployed contract.
