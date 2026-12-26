import { onchainTable } from "ponder";

import type { NotValidReason } from "./src/judge.ts";
import type { SchemaName } from "./src/schemas.ts";

/**
 * Every attestation judged, valid or not, so that anyone checking can see that one
 * was judged and not missed. `reason` is null exactly when it is valid.
 *
 * `data` is the raw attested bytes, and claims are decoded when they are read.
 * A claim is any string its author chose, and Postgres refuses text containing
 * a NUL: storing the decoded claims would let one attestation halt the indexer.
 */
export const attestation = onchainTable("attestation", (t) => ({
  uid: t.hex().primaryKey(),
  schema: t.text().$type<SchemaName>().notNull(),
  attester: t.hex().notNull(),
  data: t.hex().notNull(),
  reason: t.text().$type<NotValidReason>(),
  time: t.bigint().notNull(),
  block: t.bigint().notNull(),
}));

/**
 * The address that founded each Profile. A row is written once and never
 * removed: an address's first valid genesis is its only Profile, for good.
 */
export const founder = onchainTable("founder", (t) => ({
  address: t.hex().primaryKey(),
  profileUid: t.hex().notNull(),
}));
