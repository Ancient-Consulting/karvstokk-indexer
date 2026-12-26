/**
 * Which ProfileGenesis attestations are Profiles.
 *
 * Plain functions over ordered events: no Ponder, no network, no database. The
 * handlers call `judgeGenesis` one event at a time, and the golden fixtures run
 * through the same function, so the rule that is tested is the rule that runs.
 */
import {
  type Address,
  decodeAbiParameters,
  type Hex,
  parseAbiParameters,
} from "viem";
import { byName } from "./schemas.ts";

const GENESIS_PARAMETERS = parseAbiParameters(byName("ProfileGenesis").schema);

/** A ProfileGenesis as attested. */
export interface Genesis {
  readonly uid: Hex;
  readonly attester: Address;
  readonly expirationTime: bigint;
  readonly revocable: boolean;
  readonly data: Hex;
}

/** What the founder says about themselves. Claims, not verified facts. */
export interface Claims {
  readonly displayName: string;
  readonly authorityClaim: string;
  readonly websiteUrl: string;
  readonly ensName: string;
}

export type NotValidReason =
  | "has-expiry"
  | "not-revocable"
  | "undecodable-data"
  | "address-already-founded";

export type Judgment =
  | { readonly valid: true; readonly claims: Claims }
  | { readonly valid: false; readonly reason: NotValidReason };

/**
 * Which addresses have founded a Profile. The handlers keep this in the
 * database and the fixtures keep it in memory. There is no way to remove one,
 * because revoking a genesis doesn't free its address.
 */
export interface Founders {
  has(address: Address): Promise<boolean>;
  add(address: Address, profileUid: Hex): Promise<void>;
}

/** The claims in a genesis's data, or undefined if it doesn't decode. */
export const decodeClaims = (data: Hex): Claims | undefined => {
  try {
    const [displayName, authorityClaim, websiteUrl, ensName] =
      decodeAbiParameters(GENESIS_PARAMETERS, data) as readonly [
        string,
        string,
        string,
        string,
      ];
    return { displayName, authorityClaim, websiteUrl, ensName };
  } catch {
    return undefined;
  }
};

/**
 * Judge one genesis, and record its founder if it is valid. Call it once for
 * each genesis, in chain order: block, then log position. Attestations in one
 * block share a `time`, so time can't order them.
 *
 * The attestation's own faults are checked first, so the reason given for a
 * faulty one never depends on what else its address has done. Anything else
 * unusual, such as a recipient or a refUID, is ignored.
 */
export const judgeGenesis = async (
  genesis: Genesis,
  founders: Founders,
): Promise<Judgment> => {
  const { uid, attester } = genesis;
  const notValid = (reason: NotValidReason): Judgment => ({
    valid: false,
    reason,
  });

  if (genesis.expirationTime !== 0n) return notValid("has-expiry");
  if (!genesis.revocable) return notValid("not-revocable");
  const claims = decodeClaims(genesis.data);
  if (!claims) return notValid("undecodable-data");
  if (await founders.has(attester)) return notValid("address-already-founded");

  await founders.add(attester, uid);
  return { valid: true, claims };
};
