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
import { genesis } from "ponder:schema";
import { Hono } from "hono";
import { getAddress, type Hex } from "viem";

import { decodeClaims } from "../judge.ts";

const app = new Hono();

const find = async (uid: string) => {
  const [row] = await db
    .select()
    .from(genesis)
    .where(eq(genesis.uid, uid.toLowerCase() as Hex));
  return row;
};

const isUid = (value: string) => /^0x[0-9a-f]{64}$/i.test(value);

app.get("/profiles/:uid", async (c) => {
  const uid = c.req.param("uid");
  if (!isUid(uid)) return c.json({ error: "malformed-uid" }, 400);
  const row = await find(uid);
  if (!row || row.reason !== null) return c.json({ error: "not-found" }, 404);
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
  const uid = c.req.param("uid");
  if (!isUid(uid)) return c.json({ error: "malformed-uid" }, 400);
  const row = await find(uid);
  if (!row) return c.json({ error: "not-found" }, 404);
  const judged = { uid: row.uid, schema: "ProfileGenesis" };
  return row.reason === null
    ? c.json({ ...judged, valid: true })
    : c.json({ ...judged, valid: false, reason: row.reason });
});

export default app;
