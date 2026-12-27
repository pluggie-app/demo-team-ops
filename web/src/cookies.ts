import { z } from "zod";

/** A visitor's own sample company, opened by its key. */
export const Guest = z.object({
  workspace: z.string().max(64),
  key: z.string().min(32).max(128),
  as: z.enum(["manager", "technician"]),
});
export type Guest = z.infer<typeof Guest>;

/** A signed-in person's tokens. They stay in an HttpOnly cookie; no script can read them. */
export const Tokens = z.object({
  access: z.string().min(1),
  refresh: z.string().min(1),
  /** When the access token ends, in milliseconds. */
  until: z.number(),
});
export type Tokens = z.infer<typeof Tokens>;

export const GUEST = "__Host-tb-demo";
export const USER = "__Host-tb-session";
export const FLASH = "__Host-tb-note";

const Flash = z.object({ text: z.string().max(300), bad: z.boolean() });
export type Flash = z.infer<typeof Flash>;

export const DAY = 86_400;

const encode = (value: unknown): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** Base64url JSON, as in our cookies and in the middle of a token. */
export function decode(value: string): unknown {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
}

function read<S extends z.ZodType>(request: Request, name: string, schema: S): z.output<S> | null {
  const header = request.headers.get("cookie") ?? "";
  const value = header
    .split("; ")
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  if (!value) return null;
  try {
    return schema.safeParse(decode(value)).data ?? null;
  } catch {
    // A damaged cookie is the same as no cookie: the visitor is signed out.
    return null;
  }
}

export const readGuest = (request: Request) => read(request, GUEST, Guest);
export const readTokens = (request: Request) => read(request, USER, Tokens);
export const readFlash = (request: Request) => read(request, FLASH, Flash);

export const setCookie = (name: string, value: Guest | Tokens | Flash, seconds: number): string =>
  `${name}=${encode(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
export const dropCookie = (name: string): string =>
  `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
