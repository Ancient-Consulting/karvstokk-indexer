/**
 * The query endpoint: fixed lookups by UID. Ponder adds `/status`, `/ready`,
 * `/health` and `/metrics` itself.
 *
 * Deliberately absent: GraphQL, whose shape would follow our tables, and any
 * route that lists Profiles, which would be a directory of people.
 *
 * While the first replay is running, a UID it hasn't reached is a 404 too.
 * `/ready` says whether the replay has caught up.
 */
import { eq } from "ponder";
import { db } from "ponder:api";
import { attestation } from "ponder:schema";
import { Hono, type MiddlewareHandler } from "hono";
import { getAddress, type Hex, isHash } from "viem";

import { decodeClaims } from "../judge.ts";

const app = new Hono();

const requireUid: MiddlewareHandler = async (c, next) =>
  isHash(c.req.param("uid") ?? "")
    ? next()
    : c.json({ error: "malformed-uid" }, 400);

app.use("/profiles/:uid", requireUid);
app.use("/attestations/:uid", requireUid);

const find = async (uid: string) => {
  const [row] = await db
    .select()
    .from(attestation)
    .where(eq(attestation.uid, uid.toLowerCase() as Hex));
  return row;
};

app.get("/profiles/:uid", async (c) => {
  const row = await find(c.req.param("uid"));
  if (row?.schema !== "ProfileGenesis" || row.reason !== null) {
    return c.json({ error: "not-found" }, 404);
  }
  return c.json({
    uid: row.uid,
    foundingAddress: getAddress(row.attester),
    // Unix seconds, as EAS recorded it.
    foundedAt: Number(row.time),
    foundedAtBlock: Number(row.block),
    claims: decodeClaims(row.data),
  });
});

app.get("/attestations/:uid", async (c) => {
  const row = await find(c.req.param("uid"));
  if (!row) return c.json({ error: "not-found" }, 404);
  const { uid, schema, reason } = row;
  return reason === null
    ? c.json({ uid, schema, valid: true })
    : c.json({ uid, schema, valid: false, reason });
});

export default app;
