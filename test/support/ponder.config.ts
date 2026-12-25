/**
 * The real config, with its database in a scratch directory so that a test
 * can't touch the replay in `.ponder/`. Nothing else may differ.
 */
import config from "../../ponder.config.ts";

export default {
  ...config,
  database: {
    kind: "pglite" as const,
    directory: process.env["TEST_DATABASE_DIRECTORY"]!,
  },
};
