import { onchainTable } from "ponder";

/**
 * Every ProfileGenesis, valid or not, so that anyone checking can see that one
 * was judged and not missed. `reason` is null exactly when it is valid.
 *
 * `data` is the raw attested bytes, and claims are decoded when they are read.
 * A claim is any string its author chose, and Postgres refuses text containing
 * a NUL: storing the decoded claims would let one attestation halt the indexer.
 */
export const genesis = onchainTable("genesis", (t) => ({
  uid: t.hex().primaryKey(),
  attester: t.hex().notNull(),
  data: t.hex().notNull(),
  reason: t.text(),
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
