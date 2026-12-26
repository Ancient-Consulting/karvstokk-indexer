/**
 * A throwaway local chain that looks like Base Sepolia to the real config: same
 * chain id, same block height, and the real EAS contracts at their predeploy
 * addresses. Nothing in the indexer is told that it's a test.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { createRequire } from "node:module";
import {
  type Abi,
  type Address,
  createTestClient,
  type Hex,
  http,
  parseEventLogs,
  publicActions,
  walletActions,
  zeroHash,
} from "viem";
import { baseSepolia } from "viem/chains";
import { vi } from "vitest";

import {
  EAS,
  EAS_ABI,
  RESOLVER,
  SCHEMA_REGISTRY,
  SCHEMA_REGISTRY_ABI,
  SCHEMAS,
} from "../../src/schemas.ts";
import { START_BLOCK } from "../../src/start-block.ts";

const require = createRequire(import.meta.url);
const artifact = (name: string): { abi: Abi; bytecode: Hex } =>
  require(
    `@ethereum-attestation-service/eas-contracts/artifacts/contracts/${name}.sol/${name}.json`,
  );

/** End a child and wait for it, so no test run leaves a process behind. */
export const stop = async (child: ChildProcess | undefined) => {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((r) => child.once("exit", r));
  child.kill("SIGTERM");
  const force = setTimeout(() => child.kill("SIGKILL"), 5_000);
  await exited;
  clearTimeout(force);
};

export interface AttestRequest {
  readonly data: Hex;
  readonly expirationTime?: bigint;
  readonly revocable?: boolean;
}

export const startChain = async (
  port: number,
  { registerBeforeStart = false } = {},
) => {
  const url = `http://127.0.0.1:${port}`;
  const anvil = spawn(
    process.execPath,
    [
      require.resolve("@foundry-rs/anvil/bin.mjs"),
      ...["--port", String(port), "--chain-id", String(baseSepolia.id)],
      ...["--number", String(START_BLOCK - 20), "--silent"],
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );

  const client = createTestClient({
    chain: baseSepolia,
    mode: "anvil",
    transport: http(url),
    pollingInterval: 50,
  })
    .extend(publicActions)
    .extend(walletActions);

  const mined = (hash: Hex) => client.waitForTransactionReceipt({ hash });

  try {
    await vi.waitFor(() => client.getChainId(), { timeout: 20_000 });
    const accounts = await client.getAddresses();
    const deployer = accounts[0]!;

    // Deploy normally, then copy the code to the predeploy address. The copy
    // keeps the constructor's immutables, EAS's registry address among them.
    const place = async (name: string, at: Address, args: unknown[]) => {
      const { abi, bytecode } = artifact(name);
      const { contractAddress } = await mined(
        await client.deployContract({ abi, bytecode, args, account: deployer }),
      );
      const code = await client.getCode({ address: contractAddress! });
      await client.setCode({ address: at, bytecode: code! });
    };
    await place("SchemaRegistry", SCHEMA_REGISTRY, []);
    await place("EAS", EAS, [SCHEMA_REGISTRY]);

    const mineTo = async (block: number) => {
      const now = Number(await client.getBlockNumber({ cacheTime: 0 }));
      if (block > now) await client.mine({ blocks: block - now });
    };

    if (!registerBeforeStart) await mineTo(START_BLOCK);
    for (const { schema, revocable } of SCHEMAS) {
      await mined(
        await client.writeContract({
          address: SCHEMA_REGISTRY,
          abi: SCHEMA_REGISTRY_ABI,
          functionName: "register",
          args: [schema, RESOLVER, revocable],
          account: deployer,
        }),
      );
    }
    await mineTo(START_BLOCK);

    /** Attest under `schema` in one transaction; UIDs come back in log order. */
    const attest = async (
      account: Address,
      schema: Hex,
      requests: readonly AttestRequest[],
    ): Promise<Hex[]> => {
      const { abi } = artifact("EAS");
      const data = requests.map((r) => ({
        recipient: RESOLVER,
        expirationTime: r.expirationTime ?? 0n,
        revocable: r.revocable ?? true,
        refUID: zeroHash,
        data: r.data,
        value: 0n,
      }));
      const { logs } = await mined(
        await client.writeContract({
          address: EAS,
          abi,
          functionName: "multiAttest",
          args: [[{ schema, data }]],
          account,
        }),
      );
      return parseEventLogs({ abi: EAS_ABI, logs }).map((l) => l.args.uid);
    };

    /**
     * Bury what is there under enough blocks that Ponder replays it as history
     * instead of following it live: more than the config's reorg window, at Base
     * Sepolia's two seconds a block, which is the pace Ponder assumes.
     */
    const finalize = () => client.mine({ blocks: 320, interval: 2 });

    return { url, client, accounts, attest, finalize, stop: () => stop(anvil) };
  } catch (error) {
    await stop(anvil);
    throw error;
  }
};
