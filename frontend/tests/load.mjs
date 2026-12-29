import { build } from "esbuild";
import { fileURLToPath } from "node:url";

// Vite stylesheet imports have no meaning in Node, including the "?url" form.
const styles = {
  name: "styles",
  setup(b) {
    b.onResolve({ filter: /\.css(\?.*)?$/ }, args => ({ path: args.path, namespace: "styles" }));
    b.onLoad({ filter: /.*/, namespace: "styles" }, () => ({ contents: 'export default "";', loader: "js" }));
  },
};

/** Bundles a source module so tests can import it with its dependencies. */
export async function load(path) {
  const entry = fileURLToPath(new URL(path, import.meta.url));
  const built = await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "node", plugins: [styles] });
  return import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
}
