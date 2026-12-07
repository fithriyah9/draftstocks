export interface PriceQuote {
  symbol: string;
  priceUsd: number;
  /** Unix timestamp in seconds when the price was updated. */
  updatedAt: number;
  source: string;
}

export interface PriceProvider {
  readonly name: string;
  getQuote(symbol: string): Promise<PriceQuote>;
  getQuotes(symbols: string[]): Promise<Map<string, PriceQuote>>;
}
