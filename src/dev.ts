import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import { extname, resolve } from "node:path";
import { backend } from "../test/fake/backend";
import { FakePluggie } from "../test/fake/pluggie";
import { handle } from "../web/src/app";
import { buildWeb } from "./web";

/** The whole app on this computer against an in-memory Pluggie: no account, no token, no network. */

const PORT = Number(process.env.PORT ?? 8791);
const ORIGIN = `http://localhost:${PORT}`;
const PUBLIC = resolve("web/public");
const TYPES: Record<string, string> = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

const fake = new FakePluggie("https://pluggie.test");
fake.authOn = process.env.AUTH !== "off";
const always = { limit: async () => ({ success: true }) };
const env = {
  PLUGGIE_API_URL: fake.url,
  PLUGGIE_TOKEN: "local",
  DEMO_LIMIT: always,
  AUTH_LIMIT: always,
  WRITE_LIMIT: always,
};

const real = globalThis.fetch;
const pretend = backend(fake, (work) => void work.catch((err: unknown) => console.error(err)));
globalThis.fetch = (input, init) =>
  (input instanceof Request ? input.url : String(input)).startsWith(fake.url) ? pretend(input, init) : real(input, init);

const bodyOf = async (request: IncomingMessage): Promise<Buffer<ArrayBuffer>> => {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts);
};

await buildWeb();
createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", ORIGIN);
  // Outside the app itself: pretends that the backend is out of reach, to see those screens.
  if (url.pathname === "/__down") fake.down = !fake.down;
  const type = TYPES[extname(url.pathname)];
  if (type && !url.pathname.includes("..")) {
    const file = await readFile(PUBLIC + url.pathname).catch(() => null);
    if (file) {
      res.writeHead(200, { "content-type": type }).end(file);
      return;
    }
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const post = req.method === "POST";
  const response = await handle(
    new Request(url, { method: req.method ?? "GET", headers, ...(post ? { body: await bodyOf(req) } : {}) }),
    env,
  );
  res.statusCode = response.status;
  for (const [k, v] of response.headers) if (k !== "set-cookie") res.setHeader(k, v);
  res.setHeader("set-cookie", response.headers.getSetCookie());
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(PORT, () => console.log(`Tailboard on ${ORIGIN}`));
