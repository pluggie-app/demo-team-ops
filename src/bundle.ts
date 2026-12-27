import { resolve } from "node:path";
import { build } from "esbuild";

/** A deployed function is one JavaScript module: esbuild pulls in `core/` and its packages. */
export async function bundleFile(root: string, source: string): Promise<string> {
  const out = await build({
    entryPoints: [resolve(root, source)],
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
    platform: "neutral",
    mainFields: ["module", "main"],
    minify: true,
    keepNames: true,
    legalComments: "none",
  });
  const [file] = out.outputFiles;
  if (!file) throw new Error(`esbuild wrote nothing for ${source}`);
  return file.text;
}
