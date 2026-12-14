export interface Env {
  PUBLISHER: DurableObjectNamespace;
  COINGECKO_API_KEY: string;
  PUBLISHER_KEY: string;
  /** Overrides for local work. */
  BASE_RPC?: string;
}
/** Something the visitor can act on. Only an error's message survives the trip out of a Durable
 * Object, so the HTTP status rides at the front of it. */
export class Refusal extends Error {
  constructor(message: string, status = 400) {
    super(`${status}|${message}`);
  }
}
export function explain(e: unknown) {
  const raw = e instanceof Error ? e.message : String(e);
  const m = /(?:^|\s)(\d{3})\|(.*)$/s.exec(raw);
  return m ? { status: Number(m[1]), message: m[2] } : { status: 500, message: "Something went wrong on our side.", detail: raw.replace(/CG-\w+/g, "") };
}
