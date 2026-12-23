import path from "node:path";
import { defineConfig } from "vitest/config";

// The rules and components both apps and the server share are tested here, on their own.
export default defineConfig({
  root: import.meta.dirname,
  test: { setupFiles: [path.resolve(import.meta.dirname, "src/tests/setupReact.ts")] },
});
