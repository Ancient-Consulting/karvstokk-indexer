import { readdirSync, readFileSync } from "node:fs";
import { encodeAbiParameters, parseAbiParameters } from "viem";
import { describe, expect, it } from "vitest";
import {
  type GenesisEvent,
  judgeGenesis,
  replayGeneses,
} from "../src/judge.ts";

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
  const events: GenesisEvent[] = f.events.map((e: Record<string, string>) => ({
    ...e,
    expirationTime: BigInt(e["expirationTime"]!),
    block: BigInt(e["block"]!),
  }));
  return { rule: f.rule as string, events, judgments: f.judgments };
};

describe("golden fixtures", () => {
  it("are all here", () => {
    expect(readdirSync(dir).sort()).toEqual(NAMES.map((n) => `${n}.json`));
  });
  it.each(NAMES)("%s", (name) => {
    const { events, judgments } = load(name);
    expect(replayGeneses(events)).toEqual(judgments);
  });
});

it("refuses events out of chain order, rather than judging the wrong one first", () => {
  const { events } = load("two-in-one-block");
  expect(() => replayGeneses([...events].reverse())).toThrow(/chain order/);
});

it("judges a claim containing NUL without failing", () => {
  const { events } = load("valid-genesis");
  const data = encodeAbiParameters(
    parseAbiParameters("string,string,string,string"),
    ["a\0b", "", "", ""],
  );
  expect(judgeGenesis({ ...events[0]!, data }, false)).toMatchObject({
    valid: true,
    claims: { displayName: "a\0b" },
  });
});
