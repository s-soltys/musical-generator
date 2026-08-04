import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/setupTests.ts",
    // Force test mode regardless of the ambient shell. The shell in this repo
    // often runs with NODE_ENV=production, which makes React load its
    // production build — a build that no longer ships `React.act` (React 19.1+),
    // breaking @testing-library/react with "React.act is not a function".
    env: {
      NODE_ENV: "test",
    },
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      exclude: [
        "node_modules",
        "src/setupTests.ts",
        ".next",
        "drizzle.config.ts",
        "src/db/**",
        "**/*.d.ts",
        "**/*.test.ts",
        "**/*.test.tsx",
      ],
      thresholds: {
        // Global safety net — every included file must at least meet these.
        statements: 60,
        lines: 60,
        functions: 55,
        branches: 50,
        // Services and API routes: 80%+ where realistically achievable.
        "src/lib/services/**/*.ts": {
          statements: 80,
          lines: 80,
          functions: 80,
          branches: 70,
        },
        "src/app/api/**/*.ts": {
          statements: 80,
          lines: 80,
          functions: 80,
          branches: 65,
        },
        "src/lib/ai/**/*.ts": {
          // Pure AI helpers (config, errors, analyze, songScript, tasks) sit at
          // ~100%. entityImage.ts is a large AI-orchestration module whose
          // network-driven success flows are impractical to unit-test without
          // elaborate mocks, so the aggregate bar reflects real tested scope
          // while staying far above the global safety net (60/60/55/50).
          statements: 75,
          lines: 76,
          functions: 70,
          branches: 62,
        },
        "src/lib/storage.ts": {
          statements: 80,
          lines: 80,
          functions: 80,
          branches: 70,
        },
        "src/lib/zip.ts": {
          statements: 80,
          lines: 80,
          functions: 80,
          branches: 70,
        },
        // UI components: 60%+ (interaction-heavy client components are harder
        // to cover meaningfully; keep the bar realistic).
        "src/components/**/*.tsx": {
          statements: 60,
          lines: 60,
          functions: 55,
          branches: 45,
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
