# Program reference

Program: `3SqyrGEYaHN8CUXUU6aFQV7zrUa7FNCWLnd5cqjryJNy`, on Solana devnet. Built with Anchor 1.0 and MagicBlock's `ephemeral-rollups-sdk` 0.17.

A feed's address is derived from `["feed", publisher, mint]`.

## Instructions

### open_feed

Runs on Solana. Creates an empty feed. The publisher must sign, so nobody can open a feed in another publisher's name. The opener pays the deposit.

### delegate_feed

Runs on Solana. Hands the feed to a rollup validator. Takes the `mint`.

### publish

Runs in the rollup. Only the feed's publisher can call it.

| Argument | Type | Meaning |
| --- | --- | --- |
| `price` | `u128` | In units of 1e-15 USD |
| `source_ms` | `u64` | When the source saw it, in unix milliseconds |
| `reserve_usd` | `u64` | Dollars in the coin's pools |

### guard

Runs in the rollup. Anyone can call it, and it needs no signer. It fails if the price breaks a rule and returns a `Quote` if not.

| Rule | Type | Meaning |
| --- | --- | --- |
| `max_age_s` | `u32` | Oldest price allowed, in seconds. Always checked |
| `max_gap_bps` | `u32` | Furthest from the one-minute average. 0 is off |
| `max_jitter_bps` | `u32` | Largest typical move a minute. 0 is off |
| `min_reserve_usd` | `u64` | Smallest pools. 0 is off |
| `low`, `high` | `u128` | Allowed range. 0 is off |

`Quote` holds `price`, `avg_1m`, `age_ms` and `jitter_bps`.

### retire_feed

Runs in the rollup. The publisher or the opener can call it. Erases every price, then returns the account to Solana.

### close_feed

Runs on Solana. Closes a retired feed and sends the deposit to the opener.

## Errors

| Code | Name |
| --- | --- |
| 6000 | NotPublisher |
| 6001 | WrongFeed |
| 6002 | BadPrice |
| 6003 | OutOfOrder |
| 6004 | FromTheFuture |
| 6005 | Empty |
| 6006 | TooOld |
| 6007 | TooFarFromAverage |
| 6008 | TooJumpy |
| 6009 | TooThin |
| 6010 | OutOfRange |

## Reading a feed yourself

`decodeFeed` in `src/chain/longwave.ts` turns the account's bytes into an object. Subscribe to the rollup's WebSocket to get every change:

```ts
import { Connection } from "@solana/web3.js";
import { decodeFeed, feedAddress, ROLLUP } from "./longwave";

const rollup = new Connection(ROLLUP.http, { wsEndpoint: ROLLUP.ws });
rollup.onAccountChange(feedAddress(mint), ({ data }) => {
  const feed = decodeFeed(data);
  console.log(feed.price, feed.avg1m);
});
```

## HTTP API

| Request | Returns |
| --- | --- |
| `GET /api/feeds` | Every open feed |
| `GET /api/status` | Counts and the current send time |
| `GET /api/coverage` | The coverage table |
| `GET /api/search?q=` | Coins CoinGecko knows |
| `POST /api/watch` | Keeps feeds awake for a minute. Body: `{"mints": []}` |
| `POST /api/feeds` | Opens a free feed. Body: `{"mint": ""}` |
| `POST /api/feeds/prepare` | A transaction for your wallet to sign. Body: `{"mint": "", "opener": ""}` |
| `POST /api/feeds/confirm` | Call after it lands. Body: `{"mint": "", "sig": ""}` |
