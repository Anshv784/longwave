# Start here

Longwave puts the live CoinGecko price of any Solana coin inside a MagicBlock rollup, where a program can read it.

MagicBlock runs Solana programs at high speed in a side session called an ephemeral rollup. Its own price oracle carries 124 crypto prices. Most of the [500 busiest coins on Solana](https://longwave.anshverma.tech/app/coverage) are not among them, so a program in the rollup has no way to price them. Longwave fills that gap.

## Try it in a minute

1. Open the [receiver](/app) and pick a coin on the dial.
2. Under **Test the guard**, choose what you would accept and press **Send it**. That sends a real transaction to MagicBlock's devnet rollup. No wallet is needed.
3. Make it fail. Set **Oldest price** to 5 seconds on a quiet coin such as NVDAX. The transaction is refused, and so would anything you put after it.

## Add a coin

Paste its address in the search box. If CoinGecko can price it and its pools hold at least $1,000, you can open a feed for free. See [Open a feed](open-a-feed.md).

## Use it in your program

Add one instruction in front of your own. See [Use a feed](use-a-feed.md).

## What is real here

| | |
| --- | --- |
| Prices | Real mainnet prices from CoinGecko's live stream |
| Program | Deployed on Solana devnet at `3SqyrGEYaHN8CUXUU6aFQV7zrUa7FNCWLnd5cqjryJNy` |
| Rollup | MagicBlock's hosted devnet rollup in Asia |
| Money | None. Devnet SOL only |

It has not been audited. Read [Trust and limits](trust.md) before you build anything serious on it.
