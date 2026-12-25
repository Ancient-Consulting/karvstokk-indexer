/**
 * The wiring, end to end: the real config, handlers and routes, against a local
 * chain with EAS deployed. What each rule means is the fixtures' job
 * (`judge.test.ts`); this proves the handlers feed the judge what the chain says.
 */
import { encodeAbiParameters, type Hex, parseAbiParameters } from "viem";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { byName, EAS, EAS_ABI } from "../src/schemas.ts";
import { type GenesisRequest, startChain } from "./support/chain.ts";
import { startIndexer } from "./support/indexer.ts";

const GENESIS = byName("ProfileGenesis").uid;
const claims = (displayName: string) =>
  encodeAbiParameters(parseAbiParameters("string, string, string, string"), [
    displayName,
    "Director",
    "https://example.com",
    "",
  ]);

let chain: Awaited<ReturnType<typeof startChain>>;
let indexer: ReturnType<typeof startIndexer>;
let alice: Hex, bob: Hex, carol: Hex;
let first: Hex, second: Hex, inOneBlock: Hex[], faulty: Hex[], recovered: Hex;
let other: Hex;

const attestOne = async (
  account: Hex,
  schema: Hex,
  request: GenesisRequest,
) => {
  const [uid] = await chain.attest(account, schema, [request]);
  return uid!;
};

const valid = (uid: Hex) => ({
  status: 200,
  body: { uid, schema: "ProfileGenesis", valid: true },
});
const notValid = (uid: Hex, reason: string) => ({
  status: 200,
  body: { uid, schema: "ProfileGenesis", valid: false, reason },
});
const attestation = (uid: Hex) => indexer.get(`/attestations/${uid}`);

beforeAll(async () => {
  chain = await startChain(18545);
  [, alice, bob, carol] = chain.accounts as [Hex, Hex, Hex, Hex];
  const { attest } = chain;

  first = await attestOne(alice, GENESIS, { data: claims("Alice") });
  second = await attestOne(alice, GENESIS, { data: claims("Again") });
  inOneBlock = await attest(bob, GENESIS, [
    { data: claims("Bob\0") },
    { data: claims("Bob, later in the block") },
  ]);
  faulty = await attest(carol, GENESIS, [
    { data: claims("Carol"), expirationTime: 4_000_000_000n },
    { data: claims("Carol"), revocable: false },
    { data: "0xdeadbeef" },
  ]);
  recovered = await attestOne(carol, GENESIS, { data: claims("Carol") });
  other = await attestOne(alice, byName("EnvelopeOpened").uid, {
    data: "0x",
    revocable: false,
  });
  await chain.finalize();

  indexer = startIndexer(chain.url, 18546);
  await Promise.race([
    vi.waitFor(
      async () => expect((await indexer.get("/ready")).status).toBe(200),
      { timeout: 60_000 },
    ),
    indexer.exited.then(() => Promise.reject(new Error("the indexer exited"))),
  ]).catch((error) => {
    throw new Error(`the replay didn't finish\n${indexer.output()}`, {
      cause: error,
    });
  });
}, 120_000);

afterAll(async () => {
  await indexer?.stop();
  await chain?.stop();
});

it("answers a Profile with its claims, founding address and founding time", async () => {
  const { time } = await chain.client.readContract({
    address: EAS,
    abi: EAS_ABI,
    functionName: "getAttestation",
    args: [first],
  });
  expect(await indexer.get(`/profiles/${first}`)).toEqual({
    status: 200,
    body: {
      uid: first,
      foundingAddress: alice,
      foundedAt: Number(time),
      foundedAtBlock: expect.any(Number),
      claims: {
        displayName: "Alice",
        authorityClaim: "Director",
        websiteUrl: "https://example.com",
        ensName: "",
      },
    },
  });
});

it("judges a second genesis from the same account not valid", async () => {
  expect(await attestation(first)).toEqual(valid(first));
  expect(await attestation(second)).toEqual(
    notValid(second, "account-already-founded"),
  );
  expect((await indexer.get(`/profiles/${second}`)).status).toBe(404);
});

it("orders two in one block by log position, and survives a NUL in a claim", async () => {
  const [earlier, later] = inOneBlock as [Hex, Hex];
  expect((await indexer.get(`/profiles/${earlier}`)).body.claims).toMatchObject(
    { displayName: "Bob\0" },
  );
  expect(await attestation(later)).toEqual(
    notValid(later, "account-already-founded"),
  );
});

it("gives each fault its reason, and still lets the account found a Profile", async () => {
  const [expiring, irrevocable, undecodable] = faulty as [Hex, Hex, Hex];
  expect(await attestation(expiring)).toEqual(notValid(expiring, "has-expiry"));
  expect(await attestation(irrevocable)).toEqual(
    notValid(irrevocable, "not-revocable"),
  );
  expect(await attestation(undecodable)).toEqual(
    notValid(undecodable, "undecodable-data"),
  );
  expect(await attestation(recovered)).toEqual(valid(recovered));
});

it("follows new blocks once the replay has caught up", async () => {
  const dave = chain.accounts[4]!;
  const uid = await attestOne(dave, GENESIS, { data: claims("Dave") });
  await vi.waitFor(
    async () =>
      expect((await indexer.get(`/profiles/${uid}`)).status).toBe(200),
    { timeout: 50_000 },
  );
}, 60_000);

it("has not judged an attestation under another schema", async () => {
  expect((await attestation(other)).status).toBe(404);
});

it("refuses a malformed UID", async () => {
  expect((await indexer.get("/profiles/0x12")).status).toBe(400);
  expect((await indexer.get("/attestations/nonsense")).status).toBe(400);
});

it.each(["/", "/profiles", "/profiles/", "/attestations", "/graphql"])(
  "has no route at %s",
  async (path) => {
    expect((await indexer.get(path)).status).toBe(404);
  },
);
