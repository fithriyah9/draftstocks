export interface StockInfo {
  symbol: string;
  name: string;
}

export const STOCK_UNIVERSE: StockInfo[] = [
  { symbol: 'AAPL', name: 'Apple' },
  { symbol: 'MSFT', name: 'Microsoft' },
  { symbol: 'NVDA', name: 'NVIDIA' },
  { symbol: 'AMZN', name: 'Amazon' },
  { symbol: 'GOOGL', name: 'Alphabet' },
  { symbol: 'META', name: 'Meta Platforms' },
  { symbol: 'TSLA', name: 'Tesla' },
  { symbol: 'AMD', name: 'AMD' },
  { symbol: 'NFLX', name: 'Netflix' },
  { symbol: 'COIN', name: 'Coinbase' },
  { symbol: 'AVGO', name: 'Broadcom' },
  { symbol: 'COST', name: 'Costco' },
  { symbol: 'JPM', name: 'JPMorgan' },
  { symbol: 'V', name: 'Visa' },
  { symbol: 'MA', name: 'Mastercard' },
  { symbol: 'HD', name: 'Home Depot' },
  { symbol: 'PG', name: 'Procter & Gamble' },
  { symbol: 'CRM', name: 'Salesforce' },
  { symbol: 'ORCL', name: 'Oracle' },
  { symbol: 'PLTR', name: 'Palantir' },
];

const KNOWN_SYMBOLS = new Set<string>(STOCK_UNIVERSE.map((s) => s.symbol));

export function isKnownSymbol(symbol: string): boolean {
  return KNOWN_SYMBOLS.has(symbol);
}
