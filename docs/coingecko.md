# How CoinGecko is used

Every price in Longwave comes from CoinGecko. Without it there is no product.

| What we call | What it does here |
| --- | --- |
| WebSocket `OnchainSimpleTokenPrice` | The live price behind every feed |
| `/onchain/networks/solana/tokens/multi` | Identity, price and pool size for a coin, by address, and prices while the stream is quiet. Pool size goes on-chain and the guard can check it |
| `/onchain/search/pools` | The search box |
| `/onchain/networks/solana/trending_pools` | Suggestions when the search box is empty |
| `/coins/markets` | The 500 busiest Solana coins for the coverage page, and the lines on the landing page |
| `/coins/list` | Which Solana address belongs to which coin |
| `/onchain/wallets/{address}/balances` | The coins in a wallet, on the **Your coins** page |

## Why the stream matters

The stream sends a price about a second after CoinGecko computes it. Polling once a second would take at least 86,400 requests a day and still be slower.

## When the stream goes quiet

In our tests the stream sometimes said nothing about a busy coin for a minute or two, while its price kept moving. So while someone is watching a feed, a coin that the stream hasn't mentioned for 45 seconds is looked up through the REST API instead, about every ten seconds, until the stream speaks again.

That API doesn't say when a price changed. If the answer differs from last time, it changed at some point since we last asked, so it gets the time of that earlier look. A price can look a little older than it is, but not newer.

## How coverage is checked

MagicBlock publishes a list of the feeds in its oracle. A matching ticker isn't proof, because many coins share one. So we read each oracle account from MagicBlock's mainnet rollup and compare its price with CoinGecko's. A coin counts as covered only if both agree and the feed has been updated in the last two minutes.

## Respecting CoinGecko's terms

- The API key is a secret on the server. It is never sent to the browser.
- A feed keeps the latest price, its averages and about four minutes of points, all inside the rollup. `retire_feed` erases them before the account returns to Solana.
- Nothing is sold, and there is no bulk export.
- Every page that shows prices says **Powered by CoinGecko**.

If you run your own publisher, use your own key and read [CoinGecko's API terms](https://www.coingecko.com/en/api_terms).
