import type { FeedMeta } from "./types";
export type * from "./types";
export type Station = FeedMeta & { publishing: boolean };

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {
    throw new ApiError("Can't reach the Longwave service. Check your connection.", 0);
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new ApiError(data?.error ?? `The service answered ${res.status}.`, res.status);
  return data;
}
export interface Status {
  publisher: string;
  feeds: number;
  publishing: number;
  medianSendMs: number | null;
  updates: number;
}
