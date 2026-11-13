import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    globalSetup: ["./tests/global-setup.ts"],
    // Tests share one database; run files one after another.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
    // Every product on, so the deferred code keeps its tests; tests/two-systems.test.ts checks the default (products/activation.ts).
    env: { LAFTA_ACTIVE_PRODUCTS: "all" },
  },
});
