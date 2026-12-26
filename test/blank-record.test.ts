import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { byName, EAS } from "../src/schemas.ts";
import { startChain } from "./support/chain.ts";
import { encodeClaims } from "./support/claims.ts";
import { startIndexer } from "./support/indexer.ts";

let chain: Awaited<ReturnType<typeof startChain>>;
let blanked = 0;

/** A provider whose first answer about an attestation is a blank record. */
const provider = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const answer = await fetch(chain.url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  }).then((r) => r.json() as Promise<{ result: string }>);
  const { method, params } = JSON.parse(body);
  if (method === "eth_call" && params[0].to === EAS && blanked === 0) {
    blanked++;
    // Same shape and length, every word zero but the two offsets.
    answer.result = `0x${"20".padStart(64, "0")}${"0".repeat(64 * 9)}${"140".padStart(64, "0")}${"0".repeat(64)}`;
  }
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify(answer));
});

beforeAll(async () => {
  chain = await startChain(18549);
  await new Promise<void>((r) => provider.listen(0, "127.0.0.1", r));
}, 30_000);

afterAll(async () => {
  provider.close();
  await chain?.stop();
});

it("asks again when the provider answers with a blank record", async () => {
  const [uid] = await chain.attest(
    chain.accounts[1]!,
    byName("ProfileGenesis").uid,
    [{ data: encodeClaims("Alice") }],
  );
  await chain.finalize();
  const { port } = provider.address() as AddressInfo;
  const indexer = startIndexer(`http://127.0.0.1:${port}`, 18550);
  try {
    await Promise.race([
      vi.waitFor(
        async () =>
          expect(await indexer.get(`/attestations/${uid}`)).toMatchObject({
            status: 200,
            body: { valid: true },
          }),
        { timeout: 40_000 },
      ),
      indexer.exited.then(() => Promise.reject(new Error(indexer.output()))),
    ]);
    expect(blanked).toBe(1);
  } finally {
    await indexer.stop();
  }
}, 60_000);
