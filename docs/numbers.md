# The numbers in a feed

Every feed holds the latest price and a few figures the program works out from it. They are computed on-chain, from integers, so anyone can check them.

## Price

The latest price in units of 1e-15 US dollars. A coin worth $0.000000001 still has six digits to work with. The largest price a feed accepts is ten billion dollars.

## One-minute and five-minute averages

These are time-weighted. A price counts for as long as it was the price.

When a new price arrives, the program gives weight to the price that was **already there**, for the time it lasted. The new price gets no weight yet. That is why one strange price can't drag the average along with it: the average only moves if the strange price stays.

```text
average = (average × 60s + old price × time it lasted) ÷ (60s + time it lasted)
```

## Typical move a minute

How much the price usually moves in a minute, in hundredths of a percent. It is the square root of a running variance with a five-minute memory. Quiet time brings it down.

## In its pools

US dollars in the coin's liquidity pools, as CoinGecko reports them. A price backed by $2,000 is easy to push around. One backed by $2 million is not.

## Two clocks

| Field | Meaning |
| --- | --- |
| `source_ms` | When the price last changed, as far as CoinGecko told us. The guard measures age from this |
| `posted_ms` | When the rollup stored it |

## The trail

The last 48 prices, at least five seconds apart, so a chart can draw about four minutes of history. They live in the same account and are wiped with it.
