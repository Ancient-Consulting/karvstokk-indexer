/**
 * Where the replay of Base Sepolia starts.
 *
 * No attestation can precede its schema's registration, so starting at or just
 * before it misses nothing. Karvstokk registered the four schemas on 2026-07-31,
 * by its own records between 16:22:53 and 17:03:35 UTC (ProfileGenesis in
 * transaction
 * 0xf8b400fffe64a21d15faa5224644e87cb28794d2eb354f06b76c6dcaeb85ec28). This is
 * the block at the start of that window, worked out and not read from the chain: Base Sepolia's first block
 * is at 1695768288 (Unix time) and one follows every two seconds, so
 * (1785514973 - 1695768288) / 2. At most 41 minutes of blocks are replayed
 * for nothing.
 *
 * Because it is worked out, the replay checks it: the setup handler in
 * `index.ts` refuses to run if ProfileGenesis was already registered before
 * this block. A start that is too late would otherwise drop Profiles silently.
 */
export const START_BLOCK = 44_873_342;
