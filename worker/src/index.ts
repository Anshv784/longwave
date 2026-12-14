import { PublicKey } from "@solana/web3.js";
import { explain, Refusal, type Env } from "./env";
import { Publisher } from "./publisher";
export { Publisher };

const json = (body: unknown, status = 200, cache = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": cache ? `public, max-age=${cache}` : "no-store", "access-control-allow-origin": "*" },
  });

function address(value: unknown, what: string) {
  try {
    if (typeof value !== "string") throw 0;
    return new PublicKey(value).toBase58();
  } catch {
    throw new Refusal(`That is not a valid ${what}.`);
  }
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, "");
  const pub = env.PUBLISHER.get(env.PUBLISHER.idFromName("main")) as unknown as Publisher;
  const visitor = req.headers.get("x-real-ip") ?? req.headers.get("cf-connecting-ip") ?? "unknown";
  const body = async () => {
    const text = await req.text();
    if (text.length > 4_000) throw new Refusal("Request too large.", 413);
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Refusal("Expected JSON.");
    }
  };

  if (req.method === "GET") {
    if (path === "/status") return json(await pub.status());
    if (path === "/feeds") return json(await pub.list());
    if (path === "/trending") return json(await pub.trendingCoins(), 200, 30);
    if (path === "/coverage") return json(await pub.coverageTable(), 200, 300);
    if (path === "/ridges") return json(await pub.ridges(), 200, 600);
    if (path === "/search") {
      const q = (url.searchParams.get("q") ?? "").trim().slice(0, 64);
      if (q.length < 2) return json([]);
      return json(await pub.search(q), 200, 20);
    }
    const wallet = /^\/wallet\/(\w+)$/.exec(path);
    if (wallet) return json(await pub.walletHoldings(address(wallet[1], "wallet address")), 200, 30);
  }
  if (req.method === "POST") {
    const b = await body();
    if (path === "/watch") return json(await pub.watch(Array.isArray(b.mints) ? b.mints.filter((m): m is string => typeof m === "string") : []));
    const mint = address(b.mint, "coin address");
    if (path === "/feeds") return json(await pub.sponsor(mint, visitor));
    if (path === "/feeds/prepare") return json({ tx: await pub.prepare(mint, address(b.opener, "wallet address")) });
    if (path === "/feeds/confirm") return json(await pub.confirm(mint, typeof b.sig === "string" ? b.sig.slice(0, 100) : null));
    if (path === "/feeds/closed") return json({ closed: await pub.forget(mint) });
  }
  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(req: Request, env: Env) {
    if (req.method === "OPTIONS")
      return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET, POST" } });
    try {
      return await handle(req, env);
    } catch (e) {
      const x = explain(e);
      if (x.status >= 500) console.error(x.detail ?? x.message);
      return json({ error: x.message }, x.status);
    }
  },
};
