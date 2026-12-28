import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";

/** Bundles a source module so tests can import it with its dependencies. */
export async function load(path) {
  const entry = fileURLToPath(new URL(path, import.meta.url));
  const built = buildSync({ entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "node" });
  return import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
}
