import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import wasm from "vite-plugin-wasm";

const here = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    wasm(),
    nodePolyfills({
      globals: { Buffer: true, global: true, process: true },
      protocolImports: true,
    }),
  ],
  resolve: {
    preserveSymlinks: true,
    dedupe: ["@meshsdk/core", "react", "react-dom"],
    alias: {
      "@meshsdk/core": resolve(here, "node_modules/@meshsdk/core"),
      "vite-plugin-node-polyfills/shims/buffer": resolve(
        here,
        "node_modules/vite-plugin-node-polyfills/shims/buffer",
      ),
      "vite-plugin-node-polyfills/shims/global": resolve(
        here,
        "node_modules/vite-plugin-node-polyfills/shims/global",
      ),
      "vite-plugin-node-polyfills/shims/process": resolve(
        here,
        "node_modules/vite-plugin-node-polyfills/shims/process",
      ),
    },
  },
  server: {
    fs: {
      allow: [here, resolve(here, "..", "off-chain")],
    },
  },
  build: {
    target: "esnext",
    commonjsOptions: {
      transformMixedEsModules: true,
      strictRequires: true,
    },
  },
});
