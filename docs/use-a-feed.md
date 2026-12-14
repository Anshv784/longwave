# Use a feed

Put the guard in front of your own instruction, in the same transaction. If the price fails any limit you set, the whole transaction fails and your instruction never runs.

## From TypeScript

Copy `src/chain/longwave.ts` from the repository. It needs only `@solana/web3.js`.

```ts
import { PublicKey, Transaction } from "@solana/web3.js";
import { feedAddress, guardIx } from "./longwave";

const feed = feedAddress(new PublicKey("pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn"));

const tx = new Transaction().add(
  guardIx(feed, {
    maxAgeS: 30,            // the price last changed at most 30 seconds ago
    maxGapBps: 300,         // the price is within 3% of its one-minute average
    maxJitterBps: 100,      // it usually moves less than 1% a minute
    minReserveUsd: 50_000,  // its pools hold at least $50,000
  }),
  yourInstruction,
);
```

Send it to the rollup, not to Solana: `https://devnet-as.magicblock.app`.

`maxAgeS` is the only limit you must set. Leave out the others, or pass 0, to switch them off.

## From a Rust program

To use the number itself, call `guard` from your program. It returns the price.

```toml
longwave = { path = "programs/longwave", features = ["cpi"] }
```

```rust
let quote = longwave::cpi::guard(
    CpiContext::new(ctx.accounts.longwave.key(), longwave::cpi::accounts::Guard {
        feed: ctx.accounts.feed.to_account_info(),
    }),
    longwave::Rules {
        max_age_s: 30,
        max_gap_bps: 300,
        min_reserve_usd: 50_000,
        ..Default::default()
    },
)?
.get();

// quote.price is in units of 1e-15 USD.
let dollars = quote.price / 1_000_000_000_000_000;
```

## Check that it is the right feed

> Anyone can run a publisher, and anyone can open a feed that they control. The guard checks the price in the account you give it. It can't know which publisher you meant.

So your program must fix the address:

```rust
#[account(address = PUMP_FEED)]
pub feed: UncheckedAccount<'info>,
```

Or derive it from the publisher you trust and the coin:

```rust
let (expected, _) = Pubkey::find_program_address(
    &[b"feed", LONGWAVE_PUBLISHER.as_ref(), mint.as_ref()],
    &longwave::ID,
);
require_keys_eq!(expected, ctx.accounts.feed.key());
```

Our publisher is `9P17L1bkTrV33yvCePwcFhYLrTC8bsKBpEXCfWde78LP`.

## When the guard says no

| Code | Meaning | What to do |
| --- | --- | --- |
| 6005 | No price yet | The feed was just opened. Wait a few seconds |
| 6006 | Too old | The price hasn't changed lately, or the feed is asleep. Allow more age, or keep it awake |
| 6007 | Too far from its average | A spike or a fast move. Try again in a minute |
| 6008 | Too jumpy | Wait, or allow more |
| 6009 | Too thin | The pools are smaller than you asked for |
| 6010 | Out of range | It is outside the `low` and `high` you passed |

## Keep a feed awake

A feed that nobody is watching stops updating, so it doesn't waste requests. Tell the service you are using it at least once a minute:

```sh
curl -X POST https://longwave.anshverma.tech/api/watch \
  -H 'content-type: application/json' \
  -d '{"mints":["pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn"]}'
```

A feed opened from a wallet stays awake for a day without this.
