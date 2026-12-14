# Longwave

Live prices for any Solana coin, readable by programs inside MagicBlock rollups. Powered by CoinGecko.

**[longwave.anshverma.tech](https://longwave.anshverma.tech)** · [Receiver](https://longwave.anshverma.tech/app) · [Docs](https://longwave.anshverma.tech/docs)

![The landing page](docs/images/landing.jpg)

## The problem

MagicBlock runs Solana programs at high speed in an ephemeral rollup. Its oracle carries 124 live crypto prices. Of the 500 busiest coins on Solana, about 50 are covered. A program in the rollup can't price the rest.

Longwave opens a feed for any coin CoinGecko can price. CoinGecko streams the price, Longwave signs it into an account in the rollup, and any program can read it there. A built-in guard fails the transaction if the price is stale, jumpy, thin, or far from its own average.

## Try it

1. Open the [receiver](https://longwave.anshverma.tech/app). Every station on the dial is a live feed, read straight from the rollup by your browser.
2. Press **Send it** under **Test the guard**. It sends a real transaction to MagicBlock's devnet rollup. No wallet needed.
3. Paste a coin's address to open a feed for it, free or from your own devnet wallet.

![The receiver](docs/images/receiver.jpg)

## Use it

```ts
import { feedAddress, guardIx } from "./longwave";

const feed = feedAddress(mint);
tx.add(guardIx(feed, { maxAgeS: 30, maxGapBps: 300, minReserveUsd: 50_000 }), yourInstruction);
```

There is a Rust example in [Use a feed](docs/use-a-feed.md).

## How CoinGecko API is used

Every price comes from CoinGecko.

| Endpoint | Use |
| --- | --- |
| WebSocket `OnchainSimpleTokenPrice` | The live price behind every feed |
| `/onchain/networks/solana/tokens/multi` | Identity, price and pool size. Pool size goes on-chain, where the guard checks it |
| `/onchain/search/pools`, `/onchain/networks/solana/trending_pools` | Finding coins |
| `/coins/markets`, `/coins/list` | The coverage table and the landing page's lines |
| `/onchain/wallets/{address}/balances` | Which of your own coins a rollup can price |

![Coverage](docs/images/coverage.jpg)

More in [How CoinGecko is used](docs/coingecko.md).

## How Solana is used

- An Anchor program on devnet, [`3SqyrGEYaHN8CUXUU6aFQV7zrUa7FNCWLnd5cqjryJNy`](https://explorer.solana.com/address/3SqyrGEYaHN8CUXUU6aFQV7zrUa7FNCWLnd5cqjryJNy?cluster=devnet), stores each price, works out time-weighted averages and volatility, and runs the guard.
- Each feed is a Solana account delegated to MagicBlock's rollup. Updates there carry no fee.
- Opening a feed is one transaction, signed by your wallet. Closing it returns the deposit.
- Prices are erased in the rollup before the account returns to Solana.

## Run it

Node 22 and pnpm. This uses the hosted service, so it needs no key:

```sh
pnpm install
pnpm dev        # http://localhost:5201
```

To run your own publisher, copy `.env.example` to `worker/.dev.vars` and follow [Run your own](docs/run.md).

## Test it

```sh
pnpm test           # client encoding and formatting
pnpm test:program   # the program's arithmetic and rules
pnpm e2e            # a feed's whole life on devnet (needs keys/publisher.json with 0.05 devnet SOL)
```

## Layout

| Path | What |
| --- | --- |
| `programs/longwave` | The Anchor program |
| `src/chain` | The TypeScript client. No framework, works in Node, Workers and browsers |
| `worker` | The publisher: one Cloudflare Durable Object |
| `src/landing`, `src/app` | The site |
| `docs` | The docs, as shown on the site |

## Limits

Devnet only, and not audited. There is one price source and one signing key, so you are trusting both. See [Trust and limits](docs/trust.md).

## License

MIT. Price data by [CoinGecko](https://www.coingecko.com/en/api).
