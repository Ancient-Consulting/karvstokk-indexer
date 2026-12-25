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

/** The parts of a ProfileGenesis attestation that decide whether it is valid. */
export interface Genesis {
  readonly uid: Hex;
  readonly attester: Address;
  readonly expirationTime: bigint;
  readonly revocable: boolean;
  readonly data: Hex;
}

/** A genesis with its place in the chain. */
export interface GenesisEvent extends Genesis {
  readonly block: bigint;
  readonly logIndex: number;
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
  | "account-already-founded";

export type Judgment =
  | { readonly uid: Hex; readonly valid: true; readonly claims: Claims }
  | {
      readonly uid: Hex;
      readonly valid: false;
      readonly reason: NotValidReason;
    };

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
 * Judge one genesis. `alreadyFounded` is whether an earlier genesis from the
 * same attester was valid, and it stays true if that genesis is later revoked.
 *
 * The attestation's own faults are checked first, so the reason given for a
 * faulty one never depends on what else its account has done. Anything else
 * unusual, such as a recipient or a refUID, is ignored.
 */
export const judgeGenesis = (
  genesis: Genesis,
  alreadyFounded: boolean,
): Judgment => {
  const { uid } = genesis;
  const notValid = (reason: NotValidReason): Judgment => ({
    uid,
    valid: false,
    reason,
  });

  if (genesis.expirationTime !== 0n) return notValid("has-expiry");
  if (!genesis.revocable) return notValid("not-revocable");
  const claims = decodeClaims(genesis.data);
  if (!claims) return notValid("undecodable-data");
  if (alreadyFounded) return notValid("account-already-founded");
  return { uid, valid: true, claims };
};

const follows = (a: GenesisEvent, b: GenesisEvent): boolean =>
  b.block > a.block || (b.block === a.block && b.logIndex > a.logIndex);

/**
 * Judge a whole history, which must be in chain order: block, then log
 * position. Attestations in one block share a `time`, so time can't order them.
 */
export const replayGeneses = (events: readonly GenesisEvent[]): Judgment[] => {
  const founded = new Set<string>();
  return events.map((event, i) => {
    const previous = events[i - 1];
    if (previous && !follows(previous, event)) {
      throw new Error(`events are not in chain order at index ${i}`);
    }
    const account = event.attester.toLowerCase();
    const judgment = judgeGenesis(event, founded.has(account));
    if (judgment.valid) founded.add(account);
    return judgment;
  });
};
