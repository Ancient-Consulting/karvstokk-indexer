import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { stop } from "./chain.ts";

const root = new URL("../../", import.meta.url).pathname;
const ponderBin = join(root, "node_modules/ponder/dist/esm/bin/ponder.js");

/** Run the real indexer against `rpcUrl`, as a process of its own. */
export const startIndexer = (rpcUrl: string, port: number) => {
  const directory = mkdtempSync(join(tmpdir(), "karvstokk-indexer-"));
  // A developer's own settings must not reach the test.
  const env = { ...process.env };
  delete env["DATABASE_URL"];
  delete env["DATABASE_PRIVATE_URL"];
  const child = spawn(
    process.execPath,
    [
      ponderBin,
      ...["--config", "test/support/ponder.config.ts"],
      ...["start", "--schema", "test", "--port", String(port)],
      ...["--hostname", "127.0.0.1"],
    ],
    {
      cwd: root,
      env: {
        ...env,
        PORT: String(port),
        PONDER_RPC_URL: rpcUrl,
        TEST_DATABASE_DIRECTORY: directory,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exited = new Promise<number | null>((r) => child.once("exit", r));

  return {
    get: async (path: string) => {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      const text = await response.text();
      const json = response.headers.get("content-type")?.includes("json");
      return { status: response.status, body: json ? JSON.parse(text) : text };
    },
    exited,
    output: () => output,
    stop: async () => {
      await stop(child);
      rmSync(directory, { recursive: true, force: true });
    },
  };
};
