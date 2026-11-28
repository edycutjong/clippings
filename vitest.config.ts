import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/server/**/*.ts", "src/shared/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/server/__tests__/**", "src/server/tiles/__fixtures__/**"],
      reporter: ["text-summary", "text", "lcov"],
    },
  },
});
