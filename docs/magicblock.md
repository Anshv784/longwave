# How MagicBlock is used

A feed can update several times a second, for many coins. On Solana every one of those updates would cost a transaction fee. Inside a MagicBlock rollup they cost nothing, and a program that runs there can read the result straight away.

## Delegation

A feed begins as an ordinary account on Solana. `delegate_feed` hands it to MagicBlock's delegation program, which lets one rollup write to it. From then on:

- On Solana, the account is owned by `DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh`.
- In the rollup, it is owned by the Longwave program, and `publish` can change it.

## Nothing is written back

Most rollup programs save their state to Solana with a commit. Longwave never does while a feed is live. The only commit happens in `retire_feed`, after the prices have been erased, and it is tested: after a retire, the account on Solana holds no price.

## Endpoints

| | |
| --- | --- |
| Solana devnet | `https://rpc.magicblock.app/devnet` |
| Rollup | `https://devnet-as.magicblock.app` |
| Rollup WebSocket | `wss://devnet-as.magicblock.app` |
| Validator | `MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57` |

Your program must use the **same rollup**. An account is delegated to one validator at a time, so a program running in MagicBlock's US region can't read a feed that lives in Asia.

## Where the idea came from

MagicBlock's docs list the prices its oracle carries and stop there. If a coin isn't on the list, there is no price. Longwave is an answer to that for everything CoinGecko can price.
