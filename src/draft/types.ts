export type LeagueStatus =
  | 'forming'
  | 'drafting'
  | 'awaitingLock'
  | 'locked'
  | 'settled';

export interface Team {
  id: string;
  name: string;
  owner: string;
}

export interface Pick {
  /** 1-based overall pick number across the entire draft. */
  overall: number;
  /** 1-based round number. */
  round: number;
  teamId: string;
  symbol: string;
}

export interface PriceSnapshot {
  takenAt: number;
  prices: Record<string, number>;
}

export interface League {
  id: string;
  name: string;
  status: LeagueStatus;
  rosterSize: number;
  maxTeams: number;
  teams: Team[];
  picks: Pick[];
  lockSnapshot?: PriceSnapshot;
  finalSnapshot?: PriceSnapshot;
}
