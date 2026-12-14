/** What the Worker sends and the site reads. */
export interface CoinInfo {
  mint: string;
  id: string | null;
  symbol: string;
  name: string;
  image: string | null;
  priceUsd: number | null;
  reserveUsd: number;
  volume24h: number;
}
export type Cover = "live" | "stale" | "other-coin" | "none";
export interface Row {
  id: string;
  mint: string | null;
  symbol: string;
  name: string;
  image: string;
  marketCap: number;
  volume24h: number;
  change24h: number;
  cover: Cover;
  feed: string | null;
}
export interface Coverage {
  at: number;
  rows: Row[];
  checkedFeeds: number;
}
export interface FeedMeta {
  mint: string;
  address: string;
  symbol: string;
  name: string;
  image: string | null;
  opener: string;
  openedAt: number;
  openTx: string | null;
  pinnedUntil: number;
}
