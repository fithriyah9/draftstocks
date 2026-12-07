import type { PriceProvider, PriceQuote } from './types.js';

const DEFAULT_BASE_PRICES: Record<string, number> = {
  AAPL: 230,
  MSFT: 430,
  NVDA: 140,
  AMZN: 210,
  GOOGL: 180,
  META: 580,
  TSLA: 250,
  AMD: 155,
  NFLX: 760,
  COIN: 270,
  AVGO: 175,
  COST: 910,
  JPM: 235,
  V: 305,
  MA: 515,
  HD: 405,
  PG: 170,
  CRM: 320,
  ORCL: 185,
  PLTR: 65,
};

const SECONDS_PER_DAY = 86400;
const MAX_COMPOUND_DAYS = 3660;
const MAX_DAILY_RETURN = 0.03;

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function dailyReturn(symbol: string, dayIndex: number): number {
  const unit = fnv1a32(`${symbol}:${dayIndex}`) / 0xffffffff;
  return (unit * 2 - 1) * MAX_DAILY_RETURN;
}

export class FixturePriceProvider implements PriceProvider {
  readonly name = 'fixture';

  private readonly basePrices: Record<string, number>;
  private readonly now: () => number;

  constructor(opts: { basePrices?: Record<string, number>; now?: () => number } = {}) {
    this.basePrices = { ...(opts.basePrices ?? DEFAULT_BASE_PRICES) };
    this.now = opts.now ?? (() => Math.floor(Date.now() / 1000));
  }

  priceAt(symbol: string, atSec: number): number {
    const base = this.basePrices[symbol];
    if (base === undefined) {
      throw new Error(`No fixture base price configured for ${symbol}`);
    }

    const dayIndex = Math.floor(atSec / SECONDS_PER_DAY);
    if (dayIndex <= 0) {
      return base;
    }

    const startDay =
      Math.floor((dayIndex - 1) / MAX_COMPOUND_DAYS) * MAX_COMPOUND_DAYS + 1;
    let price = base;
    for (let day = startDay; day <= dayIndex; day++) {
      price *= 1 + dailyReturn(symbol, day);
    }
    return price;
  }

  async getQuoteAt(symbol: string, atSec: number): Promise<PriceQuote> {
    const priceUsd = this.priceAt(symbol, atSec);
    return {
      symbol,
      priceUsd,
      updatedAt: atSec,
      source: this.name,
    };
  }

  async getQuote(symbol: string): Promise<PriceQuote> {
    return this.getQuoteAt(symbol, this.now());
  }

  async getQuotes(symbols: string[]): Promise<Map<string, PriceQuote>> {
    const quotes = new Map<string, PriceQuote>();
    for (const symbol of symbols) {
      quotes.set(symbol, await this.getQuote(symbol));
    }
    return quotes;
  }
}
