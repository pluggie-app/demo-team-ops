import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

/** Builds the files the Worker serves as they are: fonts, styles, the browser script and pictures. */

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const FONTS: Record<string, [string, number]> = {
  "display-800": ["big-shoulders-display", 800],
  "text-400": ["atkinson-hyperlegible-next", 400],
  "text-600": ["atkinson-hyperlegible-next", 600],
  "text-700": ["atkinson-hyperlegible-next", 700],
  "mono-500": ["atkinson-hyperlegible-mono", 500],
  "mono-700": ["atkinson-hyperlegible-mono", 700],
};
/** Places on the day sheet. Inline styles are refused by our own content policy. */
const grid = Array.from(
  { length: 24 },
  (_, i) => `.at-${i + 1}{grid-column-start:${i + 1}}.for-${i + 1}{grid-column-end:span ${i + 1}}`,
).join("");

export async function buildWeb(): Promise<string> {
  const web = resolve(ROOT, "web");
  const out = resolve(web, "public");
  await rm(out, { recursive: true, force: true });
  await mkdir(resolve(out, "fonts"), { recursive: true });
  await cp(resolve(web, "static"), out, { recursive: true });
  for (const [name, [family, weight]] of Object.entries(FONTS))
    await cp(
      resolve(ROOT, `node_modules/@fontsource/${family}/files/${family}-latin-${weight}-normal.woff2`),
      resolve(out, `fonts/${name}.woff2`),
    );
  const made = await build({
    entryPoints: { app: resolve(web, "src/client/app.ts"), style: resolve(web, "src/styles/app.css") },
    bundle: true,
    minify: true,
    write: false,
    format: "esm",
    target: ["es2022", "chrome123", "safari17.5", "firefox125"],
    external: ["/fonts/*", "/img/*"],
    outdir: out,
    legalComments: "none",
  });
  const text = (end: string): string => {
    const file = made.outputFiles.find((f) => f.path.endsWith(end));
    if (!file) throw new Error(`esbuild wrote no ${end}`);
    return file.text;
  };
  const [script, style] = [text("app.js"), text("style.css") + grid];
  await writeFile(resolve(out, "app.js"), script);
  await writeFile(resolve(out, "app.css"), style);
  const version = createHash("sha256").update(script).update(style).digest("hex").slice(0, 10);
  const stamp = `/** Written by \`npm run build:web\`. */\nexport const VERSION = "${version}";\n`;
  const file = resolve(web, "src/build.ts");
  if ((await readFile(file, "utf8").catch(() => "")) !== stamp) await writeFile(file, stamp);
  return version;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(`web/public built, version ${await buildWeb()}`);
