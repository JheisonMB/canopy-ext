import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    include: [
      "test/unit/**/*.test.ts",
      "test/projectSkill.test.ts",
      "webview-ui/src/**/*.test.ts",
      "webview-ui/src/**/*.test.tsx",
    ],
    environment: "node",
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared"),
    },
  },
});
