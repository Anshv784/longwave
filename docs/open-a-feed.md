# Open a feed

Paste a coin's address, or search by name, in the [receiver](/app). Then choose who pays.

## For free

Longwave's own key pays the deposit. The feed updates while someone is watching it.

Each visitor can open four free feeds a day, and the service opens 40 a day in total.

## From your wallet

You pay about 0.0072 devnet SOL plus a small transaction fee, and you own the feed. In return:

- It keeps updating for 24 hours, watched or not.
- You can close it whenever you like. In our test run 0.0270 of 0.0300 SOL came back, so a feed costs about 0.003 SOL to open and close.

You need a wallet that supports devnet, set to devnet. [Solana's faucet](https://faucet.solana.com) gives out devnet SOL. If you don't have a wallet, the **practice wallet** makes a key in your browser. You can send it devnet SOL like any other address.

Your wallet signs one transaction. It does two things: it creates the feed on Solana, then hands it to MagicBlock's rollup. Our publisher has already signed the same transaction, which is how the feed knows whose prices to accept.

## Which coins work

A coin can have a feed if CoinGecko knows it on Solana and its pools hold at least $1,000. Below that, a price means very little.

The service keeps at most 60 feeds at once.

## Close your feed

Open the feed and choose **Close my feed**. You approve twice:

1. In the rollup. This wipes every price in the account, then sends it back to Solana.
2. On Solana, a few seconds later. This closes the account and returns the deposit.
