import { encodeAbiParameters, parseAbiParameters } from "viem";

/**
 * A genesis's data. The types are written out again here, not read from
 * `schemas.ts`, so that a changed schema string fails the tests.
 */
export const encodeClaims = (displayName: string) =>
  encodeAbiParameters(parseAbiParameters("string, string, string, string"), [
    displayName,
    "Director",
    "https://example.com",
    "",
  ]);
