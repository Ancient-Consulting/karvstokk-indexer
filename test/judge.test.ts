import { readdirSync, readFileSync } from "node:fs";
import {
  type Address,
  encodeAbiParameters,
  type Hex,
  parseAbiParameters,
} from "viem";
import { describe, expect, it } from "vitest";

import { type Founders, type Genesis, judgeGenesis } from "../src/judge.ts";

const dir = new URL("./fixtures/", import.meta.url);
const NAMES = [
  "faulty-then-valid",
  "genesis-with-expiry",
  "ignored-oddity",
  "irrevocable-genesis",
  "second-genesis-same-account",
  "two-in-one-block",
  "undecodable-genesis",
  "valid-genesis",
];

const load = (name: string) => {
  const f = JSON.parse(readFileSync(new URL(`${name}.json`, dir), "utf8"));
  const events: (Genesis & { block: string; logIndex: number })[] =
    f.events.map((e: Record<string, string>) => ({
      ...e,
      expirationTime: BigInt(e["expirationTime"]!),
    }));
  return { rule: f.rule as string, events, judgments: f.judgments };
};

const inMemory = (): Founders => {
  const founded = new Map<Address, Hex>();
  return {
    has: async (address) => founded.has(address),
    add: async (address, uid) => void founded.set(address, uid),
  };
};

describe("golden fixtures", () => {
  it("are all here", () => {
    expect(readdirSync(dir).sort()).toEqual(NAMES.map((n) => `${n}.json`));
  });
  it.each(NAMES)("%s lists its events in chain order", (name) => {
    const place = load(name).events.map((e) => [Number(e.block), e.logIndex]);
    expect(place).toEqual(
      place.toSorted(([a, i], [b, j]) => a! - b! || i! - j!),
    );
  });
  it.each(NAMES)("%s", async (name) => {
    const { events, judgments } = load(name);
    const founders = inMemory();
    const judged = [];
    for (const event of events) {
      judged.push({ uid: event.uid, ...(await judgeGenesis(event, founders)) });
    }
    expect(judged).toEqual(judgments);
  });
});

it("judges a claim containing NUL without failing", async () => {
  const [event] = load("valid-genesis").events;
  const data = encodeAbiParameters(
    parseAbiParameters("string, string, string, string"),
    ["a\0b", "", "", ""],
  );
  expect(await judgeGenesis({ ...event!, data }, inMemory())).toMatchObject({
    valid: true,
    claims: { displayName: "a\0b" },
  });
});
