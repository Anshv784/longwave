# Run your own

You need Node 22, pnpm, a CoinGecko API key with WebSocket access, and a little devnet SOL. Rust and the Solana tools are only needed to change the program.

## The site alone

```sh
pnpm install
pnpm dev
```

It opens at `http://localhost:5201` and uses the hosted service, so it works without a key.

## Your own publisher

1. Make a publisher key and give it devnet SOL. Each feed needs about 0.0072.

```sh
mkdir -p keys
solana-keygen new --no-bip39-passphrase -o keys/publisher.json
solana airdrop 1 $(solana-keygen pubkey keys/publisher.json) -u devnet
```

2. Copy `.env.example` to `worker/.dev.vars` and fill in both values.

3. Set `PUBLISHER` in `src/chain/longwave.ts` to your key's address.

4. Start the service, then the site.

```sh
cd worker && npx wrangler dev
# in another terminal
API=http://localhost:8787 pnpm dev
```

To deploy it, run `npx wrangler deploy`, then `npx wrangler secret put` for `COINGECKO_API_KEY` and `PUBLISHER_KEY`. It fits in Cloudflare's free plan.

## Tests

```sh
pnpm test:program   # the program's arithmetic and rules
pnpm test           # the client's encoding and formatting
pnpm e2e            # a feed's whole life on devnet and the real rollup
```

`pnpm e2e` needs `keys/publisher.json` with about 0.05 devnet SOL. It uses a throwaway coin address, and returns most of the SOL at the end.

## Changing the program

Devnet needs the newer SBPF v3 format:

```sh
cargo build-sbf --manifest-path programs/longwave/Cargo.toml --arch v3 --tools-version v1.57
solana program deploy -u devnet --program-id keys/program.json target/deploy/longwave.so
```

Use Solana CLI 4.3 or newer to deploy. Older ones can't read v3 programs.
