import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import ts from "typescript";

const LIB_IMPORT = /^import (?:type )?\{[^}]*\} from "\.\/_lib\.ts";\n/gm;

/**
 * A deployed function is one JavaScript module with no imports: inline the shared lib, drop the
 * import lines and strip the types, because the runtime does not parse TypeScript.
 */
export function bundleFunction(source: string, lib: string): string {
  const body = source.replace(LIB_IMPORT, "");
  return ts.transpileModule(`${lib}\n${body}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
}

export function bundleFile(root: string, sourcePath: string): string {
  const path = resolve(root, sourcePath);
  return bundleFunction(
    readFileSync(path, "utf8"),
    readFileSync(resolve(dirname(path), "_lib.ts"), "utf8"),
  );
}
