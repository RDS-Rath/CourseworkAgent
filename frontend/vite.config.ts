import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-ignore: the project has no Node type definitions
import { readFileSync } from "node:fs";

// pdfjs loads these scanned-image decoders by name, so ship them unhashed.
const pdfDecoders = {
  name: "pdfjs-decoders",
  apply: "build" as const,
  generateBundle(this: { emitFile(file: { type: "asset"; fileName: string; source: string }): string }) {
    for (const file of ["jbig2_nowasm_fallback.js", "openjpeg_nowasm_fallback.js", "LICENSE_JBIG2", "LICENSE_OPENJPEG", "LICENSE_PDFJS_JBIG2", "LICENSE_PDFJS_OPENJPEG"]) {
      const source = readFileSync(new URL("./node_modules/pdfjs-dist/wasm/" + file, import.meta.url), "utf8");
      this.emitFile({ type: "asset", fileName: "pdfjs-wasm/" + file, source });
    }
  },
};

export default defineConfig({
  plugins: [react(), pdfDecoders],
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
  },
});
