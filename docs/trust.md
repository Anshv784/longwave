# Trust and limits

Using Longwave means trusting a few parties. Here they are.

## Who you trust

- **CoinGecko**, for the number. There is one source.
- **Our key**, for passing it on unchanged. The publisher signs every price. If that key were stolen, the thief could publish false prices.
- **MagicBlock's validator**, for running the program honestly in the rollup.

Oracles like Pyth combine many reporters. This doesn't. It suits games, small markets, demos and limits. It doesn't suit large amounts of money.

## What the program enforces

Even with our key, nobody can:

- publish a price older than the last one, or from the future;
- change the averages directly, because the program works them out;
- write to a feed that belongs to another publisher.

The person who opened a feed can retire it. They can't publish to it.

## What the guard can't do

The guard reads whichever feed it is given. Your program has to [check that it is the right one](use-a-feed.md#check-that-it-is-the-right-feed).

A price can also be real and still be bad. Someone can push a thin pool's price for a minute and the average will follow. Set `minReserveUsd`, and keep limits on what one transaction can do.

## Limits today

| | |
| --- | --- |
| Network | Devnet only |
| Audit | None |
| Uptime | No promise. If the service stops, prices get old and guards refuse them |
| Feeds at once | 60 |
| Region | One rollup, in Asia |

## About the coverage numbers

We check the 500 busiest coins in CoinGecko's Solana category, by trading volume everywhere. The coins MagicBlock already covers are the biggest ones, and they make up most of that volume. The gap is in the number of coins, not in dollars traded.
