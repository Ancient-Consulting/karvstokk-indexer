import { expect, it } from "vitest";

import { startChain } from "./support/chain.ts";
import { startIndexer } from "./support/indexer.ts";

it("refuses to run when the schema was registered before the start block", async () => {
  const chain = await startChain(18547, { registerBeforeStart: true });
  await chain.finalize();
  const indexer = startIndexer(chain.url, 18548);
  try {
    expect(await indexer.exited).not.toBe(0);
    expect(indexer.output()).toContain("Lower START_BLOCK");
  } finally {
    await indexer.stop();
    await chain.stop();
  }
}, 60_000);
