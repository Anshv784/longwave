# How it works

A trade happens on Solana. CoinGecko sees it and streams a new price. Longwave signs that price into an account inside the rollup. Your program reads the account.

## The pieces

| Piece | What it does |
| --- | --- |
| CoinGecko | Streams prices for every open feed over one connection |
| Publisher | A Cloudflare Durable Object. It holds the stream and the signing key |
| Program | An Anchor program. It keeps the price, works out its averages, and runs the guard |
| Rollup | MagicBlock's devnet rollup, where the feed account lives while it is open |
| This site | Reads feeds straight from the rollup. Our server is not in between |

## From trade to program

1. CoinGecko's `OnchainSimpleTokenPrice` stream sends a price with the time of the trade.
2. The publisher waits up to 150 milliseconds to collect other coins' prices, then puts up to six in one transaction.
3. The transaction goes to the rollup. It carries no fee.
4. The program refuses anything older than what it has, or more than ten seconds ahead of the rollup's clock.
5. It updates the averages, then stores the new price over the old one.

The rollup usually accepts an update in about 0.3 seconds, measured from Cloudflare. The current figure is at [/api/status](https://longwave.anshverma.tech/api/status).

## The life of a feed

```text
open_feed      Solana   creates the account
delegate_feed  Solana   hands it to the rollup
publish        rollup   many times, with no fee
guard          rollup   by anyone, many times
retire_feed    rollup   wipes the prices, sends the account back
close_feed     Solana   returns the deposit to whoever opened it
```

## Sleeping and waking

When nobody has watched a feed for a minute, the publisher stops paying attention to it. When no feed is being watched, it drops the CoinGecko connection too. Opening a feed on this site wakes it up, and a price usually arrives within a few seconds.

A sleeping feed is safe to rely on, because its price gets old. Any guard with a sensible `maxAgeS` refuses it.
