/**
 * The Ponder handlers. They fetch, call the judge and store; every rule is in
 * `judge.ts`. Ponder delivers events in chain order (block, then log position)
 * and undoes what a reorg removes.
 */
import { ponder } from "ponder:registry";
import { founder, genesis } from "ponder:schema";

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

ponder.on("EAS:Attested", async ({ event, context }) => {
  const { uid } = event.args;

  // The event has no expiry, revocability or data, so read the attestation.
  const attestation = await context.client.readContract({
    address: EAS,
    abi: EAS_ABI,
    functionName: "getAttestation",
    args: [uid],
  });
  // EAS answers an unknown UID with a blank record, which would be judged "not
  // revocable". A provider that hasn't caught up must not decide a judgment.
  if (attestation.uid !== uid) {
    throw new Error(`the RPC provider has no attestation ${uid} at its block`);
  }

  const { attester, data } = attestation;
  const founded = await context.db.find(founder, { address: attester });
  const judgment = judgeGenesis(attestation, founded !== null);

  await context.db.insert(genesis).values({
    uid,
    attester,
    data,
    reason: judgment.valid ? null : judgment.reason,
    time: attestation.time,
    block: event.block.number,
  });
  if (judgment.valid) {
    await context.db
      .insert(founder)
      .values({ address: attester, profileUid: uid });
  }
});
