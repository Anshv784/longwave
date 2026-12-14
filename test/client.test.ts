import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import * as L from "../src/chain/longwave";
import { ago, usd } from "../src/format";
import { predict } from "../src/app/rules";

describe("prices", () => {
  it("keeps every digit of a tiny price", () => {
    expect(L.toRaw("0.000001852")).toBe(1_852_000_000n);
    expect(L.toRaw("126.6034")).toBe(126_603_400_000_000_000n);
    expect(L.toUsd(L.toRaw("0.00000000123"))).toBeCloseTo(1.23e-9, 15);
  });
  it("writes small prices with the zeros counted", () => {
    expect(usd(0.000001852)).toBe("$0.0₅1852");
    expect(usd(0.002386)).toBe("$0.002386");
    expect(usd(1234.5)).toBe("$1,234.50");
    expect(usd(null)).toBe("–");
  });
  it("writes ages", () => {
    expect(ago(1_500)).toBe("1.5s");
    expect(ago(120_000)).toBe("2m");
    expect(ago(-5)).toBe("0.0s");
  });
});

describe("client", () => {
  const mint = new PublicKey("pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn");
  it("derives the live PUMP feed", () => {
    expect(L.feedAddress(mint).toBase58()).toBe("HDK4RrG5ocgLw7QRN6QvV7DfaXpLhF96x1RG8BHDpQX7");
  });
  it("gives each publisher its own feeds", () => {
    expect(L.feedAddress(mint, Keypair.generate().publicKey).equals(L.feedAddress(mint))).toBe(false);
  });
  it("asks for no signer in the guard", () => {
    const ix = L.guardIx(L.feedAddress(mint), { maxAgeS: 30 });
    expect(ix.keys).toHaveLength(1);
    expect(ix.keys[0]).toMatchObject({ isSigner: false, isWritable: false });
    expect(ix.data).toHaveLength(8 + 4 + 4 + 4 + 8 + 16 + 16);
    expect(ix.data.readUInt32LE(8)).toBe(30);
  });
  it("reads the program's error out of a failed transaction", () => {
    expect(L.errorCode({ InstructionError: [0, { Custom: 6007 }] })).toBe(6007);
    expect(L.errorCode({ InstructionError: [0, "InvalidAccountData"] })).toBe(null);
  });
});

describe("the page's prediction matches the program's order of checks", () => {
  const now = 1_800_000_000_000;
  const feed = { updates: 5, sourceMs: now - 10_000, price: 1, avg1m: 1, jitterBps: 40, reserveUsd: 60_000 } as L.Feed;
  const all = { maxAgeS: 30, maxGapBps: 300, maxJitterBps: 100, minReserveUsd: 50_000 };
  it.each([
    [{}, null],
    [{ updates: 0 }, 6005],
    [{ sourceMs: now - 31_000 }, 6006],
    [{ price: 1.04 }, 6007],
    [{ jitterBps: 101 }, 6008],
    [{ reserveUsd: 49_999 }, 6009],
  ])("%o gives %s", (change, code) => expect(predict({ ...feed, ...change }, all, now)).toBe(code));
  it("ignores rules that are switched off", () => {
    expect(predict({ ...feed, price: 9, jitterBps: 9_999, reserveUsd: 0 }, { maxAgeS: 30, maxGapBps: 0 }, now)).toBe(null);
  });
});
