import { defineConfig } from "vitest/config";

// Only the pure logic is unit tested: hashing, cover-letter keyword matching and
// the offline queue. DOM interaction against a real LinkedIn page is out of
// scope for the MVP.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
