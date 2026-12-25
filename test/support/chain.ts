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
} from "viem";
import { baseSepolia } from "viem/chains";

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

/** Poll until `probe` returns something, or fail after `timeout` ms. */
export const until = async <T>(
  what: string,
  probe: () => Promise<T | undefined | false>,
  timeout = 60_000,
): Promise<T> => {
  const deadline = Date.now() + timeout;
  for (;;) {
    const result = await probe().catch(() => undefined);
    if (result) return result;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
};

/** End a child and wait for it, so no test run leaves a process behind. */
export const stop = async (child: ChildProcess | undefined) => {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((r) => child.once("exit", r));
  child.kill("SIGTERM");
  const force = setTimeout(() => child.kill("SIGKILL"), 5_000);
  await exited;
  clearTimeout(force);
};

export interface GenesisRequest {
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
    await until("anvil", () => client.getChainId());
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
      requests: readonly GenesisRequest[],
    ): Promise<Hex[]> => {
      const { abi } = artifact("EAS");
      const data = requests.map((r) => ({
        recipient: RESOLVER,
        expirationTime: r.expirationTime ?? 0n,
        revocable: r.revocable ?? true,
        refUID: `0x${"0".repeat(64)}`,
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
     * instead of following it live. It counts 90 blocks as final here.
     */
    const finalize = () => client.mine({ blocks: 120, interval: 2 });

    return { url, client, accounts, attest, finalize, stop: () => stop(anvil) };
  } catch (error) {
    await stop(anvil);
    throw error;
  }
};
