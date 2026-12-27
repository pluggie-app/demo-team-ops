import { bindings, defineConfig, triggers } from "cf/config";

import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

/** Per visitor address and minute. A sample company is the costliest thing a stranger can ask for. */
const perMinute = (namespace: string, limit: number) => bindings.rateLimit({ namespace, simple: { limit, period: 60 } });

export default defineConfig({
  worker: {
    name: "team-ops",
    domains: ["team-ops.pluggie.app"],
    workersDev: true,
    compatibilityDate: "2026-08-01",
    entrypoint,
    assets: { notFoundHandling: "none", htmlHandling: "none" },
    // The Pluggie job does the same at ten past; both are safe to repeat.
    triggers: [triggers.scheduled({ schedule: "40 * * * *" })],
    env: {
      PLUGGIE_API_URL: bindings.text("https://pluggie.app"),
      // Set to "open" once Auth is turned on for the project.
      ACCOUNTS: bindings.text("closed"),
      DEMO_LIMIT: perMinute("7301", 5),
      AUTH_LIMIT: perMinute("7302", 10),
      WRITE_LIMIT: perMinute("7303", 120),
    },
  },
});
