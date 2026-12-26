/**
 * The Ponder handlers. They fetch, call the judge and store; every rule is in
 * `judge.ts`. Ponder delivers events in chain order (block, then log position)
 * and undoes what a reorg
 * removes, up to `reorgWindow` in `ponder.config.ts`.
 */
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { type Context, ponder } from "ponder:registry";
import { attestation as attestationTable, founder } from "ponder:schema";
import { type Hex, toHex } from "viem";

import { judgeGenesis } from "./judge.ts";
import {
  byName,
  EAS,
  EAS_ABI,
  SCHEMA_REGISTRY,
  SCHEMA_REGISTRY_ABI,
} from "./schemas.ts";
import { START_BLOCK } from "./start-block.ts";

ponder.on("EAS:setup", async ({ context }) => {
  const { uid } = byName("ProfileGenesis");
  const registered = await context.client.readContract({
    address: SCHEMA_REGISTRY,
    abi: SCHEMA_REGISTRY_ABI,
    functionName: "getSchema",
    args: [uid],
    blockNumber: BigInt(START_BLOCK - 1),
  });
  if (registered.uid === uid) {
    throw new Error(
      `ProfileGenesis was registered before block ${START_BLOCK}, where this ` +
        `replay starts, so it could miss Profiles. Lower START_BLOCK.`,
    );
  }
});

/**
 * EAS answers an unknown UID with a blank record, which would be judged "not
 * revocable". A provider that hasn't caught up must not decide a judgment, so
 * ask again, and stop if it still has nothing.
 *
 * Ponder keeps every answer for good, a blank one included, and would repeat it
 * even after a restart. A repeat is therefore sent from a random address, which
 * a view function ignores but Ponder sees as a new question.
 */
const readAttestation = async (
  { client }: Pick<Context, "client">,
  uid: Hex,
) => {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) await sleep(250 * 2 ** attempt);
    const attestation = await client.readContract({
      address: EAS,
      abi: EAS_ABI,
      functionName: "getAttestation",
      args: [uid],
      ...(attempt > 0 && { account: toHex(randomBytes(20)) }),
    });
    if (attestation.uid === uid) return attestation;
  }
  throw new Error(`the RPC provider has no attestation ${uid} at its block`);
};

ponder.on("EAS:Attested", async ({ event, context }) => {
  const { uid } = event.args;

  // The event has no expiry, revocability or data, so read the attestation.
  const attestation = await readAttestation(context, uid);
  const judgment = await judgeGenesis(attestation, {
    has: async (address) =>
      (await context.db.find(founder, { address })) !== null,
    add: async (address, profileUid) => {
      await context.db.insert(founder).values({ address, profileUid });
    },
  });

  await context.db.insert(attestationTable).values({
    uid,
    schema: "ProfileGenesis",
    attester: attestation.attester,
    data: attestation.data,
    reason: judgment.valid ? null : judgment.reason,
    time: attestation.time,
    block: event.block.number,
  });
});
