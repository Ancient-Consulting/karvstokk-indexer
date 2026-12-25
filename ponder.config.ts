import { createConfig } from "ponder";

import { byName, EAS, EAS_ABI } from "./src/schemas.ts";
import { START_BLOCK } from "./src/start-block.ts";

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
      rpc: process.env["PONDER_RPC_URL"] ?? "https://sepolia.base.org",
      // What the public endpoint allows. Stated rather than left for Ponder to
      // discover, which it does by reading error messages.
      ethGetLogsBlockRange: 2000,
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
