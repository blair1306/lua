import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function offlineServiceWorker(): Plugin {
  let dist: string;
  return {
    name: "offline-service-worker",
    apply: "build",
    configResolved(config) { dist = resolve(config.root, config.build.outDir); },
    closeBundle() {
      const files: string[] = [];
      const walk = (directory: string) => {
        for (const entry of readdirSync(directory)) {
          const full = join(directory, entry);
          if (statSync(full).isDirectory()) walk(full);
          else if (entry !== "sw.js") files.push(relative(dist, full).replaceAll("\\", "/"));
        }
      };
      walk(dist);
      files.sort();
      const hash = createHash("sha256");
      for (const file of files) {
        hash.update(file);
        hash.update(readFileSync(join(dist, file)));
      }
      const digest = hash.digest("hex").slice(0, 12);
      const assets = ["./", ...files.map((file) => `./${file}`)];
      const template = readFileSync(resolve(process.cwd(), "public", "sw.js"), "utf8");
      const worker = template
        .replace("__HASH__", digest)
        .replace("__ASSETS__", JSON.stringify(assets));
      writeFileSync(join(dist, "sw.js"), worker);
    },
  };
}

export default defineConfig({
  base: process.env.PAGES_BASE_PATH ?? "/",
  plugins: [react(), offlineServiceWorker()],
  worker: { format: "es" },
  build: {
    target: "es2022",
    modulePreload: { polyfill: false },
    minify: "terser",
    cssMinify: "lightningcss",
    terserOptions: {
      ecma: 2022,
      compress: { passes: 2, unsafe: true, pure_getters: true, unsafe_arrows: true, drop_console: true },
      mangle: true,
      format: { comments: false },
    },
  },
});
