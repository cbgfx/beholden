import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";
import fs from "node:fs";
import { licenseNoticePlugin } from "../scripts/licensing/licenseBanner.mjs";

const APP_ROOT = fs.realpathSync.native(import.meta.dirname);

export default defineConfig(({ mode }) => {
  // Read root .env files; deployment environment variables take precedence.
  const env = loadEnv(mode, path.resolve(APP_ROOT, ".."), "");
  const WEB_PORT = Number(env.WEB_PLAYER_PORT ?? 5175);
  const SERVER_PORT = Number(env.SERVER_PORT ?? 5174);
  const APP_VERSION = (JSON.parse(fs.readFileSync(path.resolve(APP_ROOT, "../server/package.json"), "utf8")) as { version: string }).version;
  const allowedHosts = [
    "localhost",
    "127.0.0.1",
    ...(env.WEB_PLAYER_ALLOWED_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean),
  ];

  return {
    test: {
      setupFiles: [path.resolve(APP_ROOT, "../shared/src/tests/setupReact.ts")],
    },
    // Windows treats C: and c: as one path; the bundler's module graph does not.
    // Normalize before resolving entries so React and Router are never bundled twice.
    root: APP_ROOT,
    plugins: [{ name: "canonical-windows-root", config(config) {
      if (process.platform === "win32") return { root: fs.realpathSync.native(config.root ?? APP_ROOT) };
    } }, react(), licenseNoticePlugin],
    resolve: { alias: { "@": path.resolve(APP_ROOT, "./src") } },
    define: {
      __SERVER_PORT__: SERVER_PORT,
      __APP_VERSION__: JSON.stringify(APP_VERSION),
    },
    base: "/",
    build: {
      outDir: "dist",
      rollupOptions: {
        output: {
          codeSplitting: { includeDependenciesRecursively: false, groups: [{ name(id) {
            const normalizedId = id.replaceAll("\\", "/");
            const locale = /\/src\/i18n\/locales\/([^/]+)\//.exec(normalizedId)?.[1];
            if (locale && locale !== "en") return `locale-${locale}`;
            if (normalizedId.includes("/node_modules/react-router-dom/")) return "vendor-router";
            if (normalizedId.includes("/node_modules/react/") || normalizedId.includes("/node_modules/react-dom/")) {
              return "vendor-react";
            }
            // Character transfer validation is only needed on the lazy home screen. Keeping it out
            // of the broad shared-domain chunk avoids making Zod part of every player-app startup.
            if (normalizedId.includes("/shared/src/domain/characterExport") || normalizedId.includes("/node_modules/zod/")) return "character-export-schema";
            // Keep the build engine and its rules out of the startup transport chunk.
            if (normalizedId.includes("/shared/src/domain/featOrigins")) return "character-build";
            if (normalizedId.includes("/shared/src/domain/classFeatChoices")) return "character-build";
            if (normalizedId.includes("/shared/src/domain/classFeatureChoices")) return "character-build";
            if (/\/shared\/src\/domain\/characterBuild(?!Fields|Commands)/.test(normalizedId)) return "character-build";
            if (/\/shared\/src\/domain\/progression(?:Hp|Reduction)/.test(normalizedId)) return "character-build";
            if (normalizedId.includes("/shared/src/domain/") || normalizedId.includes("/shared/src/api/")) {
              return "shared-domain";
            }
            // Keep character helpers with the lazy views that use them.

            // Keep heavy character rules in a dedicated async chunk that can be cached across
            // CharacterView, CharacterCreatorView, and LevelUpView.
            if (
              normalizedId.includes("/domain/character/parseFeatureEffects") ||
              normalizedId.includes("/domain/character/parseFeatureEffectsDerived")
            ) {
              return "character-feature-effects";
            }

            return undefined;
          } }] },
        },
      },
    },
    server: {
      host: "0.0.0.0",
      port: WEB_PORT,
      strictPort: true,
      allowedHosts,
      fs: {
        // shared/ sits outside this app's root, and its icons load their SVGs through an
        // import.meta.glob. Without this, Vite (and Vitest, which uses the same config) refuses to
        // read them: "Denied ID .../shared/src/icons/svg/....svg?raw".
        allow: [path.resolve(APP_ROOT, "..")],
      },
      proxy: {
        "/api": {
          target: `http://localhost:${SERVER_PORT}`,
          configure: (proxy) => {
            proxy.on("error", () => {});
          },
        },
        "/campaign-images": {
          target: `http://localhost:${SERVER_PORT}`,
          configure: (proxy) => {
            proxy.on("error", () => {});
          },
        },
        "/player-images": {
          target: `http://localhost:${SERVER_PORT}`,
          configure: (proxy) => {
            proxy.on("error", () => {});
          },
        },
        "/character-images": {
          target: `http://localhost:${SERVER_PORT}`,
          configure: (proxy) => {
            proxy.on("error", () => {});
          },
        },
        "/binder-mortal-images": {
          target: `http://localhost:${SERVER_PORT}`,
          configure: (proxy) => {
            proxy.on("error", () => {});
          },
        },
        "/ws": {
          target: `http://localhost:${SERVER_PORT}`,
          ws: true,
          // No changeOrigin: the server checks that Origin matches Host, so the original Host must reach it.
          configure: (proxy) => {
            proxy.on("error", () => {});
            proxy.on("proxyReqWs", (_proxyReq, _req, socket) => {
              socket.on("error", () => {});
            });
          },
        },
      },
    },
    preview: {
      host: "0.0.0.0",
      port: WEB_PORT,
      strictPort: true,
      allowedHosts,
    },
  };
});
