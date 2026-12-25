import { createConfig } from "ponder";

import { byName, EAS, EAS_ABI } from "./src/schemas.ts";
import { START_BLOCK } from "./src/start-block.ts";

const PUBLIC_RPC = "https://sepolia.base.org";
const rpc = process.env["PONDER_RPC_URL"];

/**
 * One deployment indexes one chain. This one is Base Sepolia.
 *
 * `PONDER_RPC_URL` is how you point it at a provider of your own. If that URL
 * carries a key, it belongs in your environment or an untracked `.env.local`,
 * never in this file: everything committed here is public for good.
 */
export default createConfig({
  chains: {
    baseSepolia: {
      id: 84532,
      rpc: rpc || PUBLIC_RPC,
      // What the public endpoint allows. Not set for any other provider: Ponder
      // works out a provider's limit itself, but only when none is given.
      ...(rpc ? {} : { ethGetLogsBlockRange: 2000 }),
      // Ponder can undo a reorg this many seconds deep, and this is its maximum.
      // It stops at a deeper one, and the database then has to be rebuilt.
      reorgWindow: 600,
      // One block every two seconds. Asking more often re-reads the same one.
      pollingInterval: 2000,
    },
  },
  contracts: {
    EAS: {
      chain: "baseSepolia",
      abi: EAS_ABI,
      address: EAS,
      startBlock: START_BLOCK,
      filter: {
        event: "Attested",
        args: { schemaUID: byName("ProfileGenesis").uid },
      },
    },
  },
});
