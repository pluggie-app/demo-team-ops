import { z } from "zod";
import { OpsError } from "./errors";
import { Store, type Fetch, type Gateway } from "./gateway";
import { TABLES, type RowOf, type WorkspaceRow } from "./model";

/** Who is calling, as the Worker passes it on: proof only, never a claimed role or person. */
export const SessionInput = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("none") }),
  z.strictObject({ kind: z.literal("user"), accessToken: z.string().min(1).max(8192) }),
  z.strictObject({
    kind: z.literal("guest"),
    workspace: z.string().max(64),
    key: z.string().min(32).max(128),
    as: z.enum(["manager", "technician"]),
  }),
]);
export type SessionInput = z.infer<typeof SessionInput>;

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface Member {
  me: RowOf<"members">;
  workspace: WorkspaceRow;
  store: Store;
}

const Jwks = z.object({
  keys: z.array(z.looseObject({ kid: z.string(), kty: z.string(), crv: z.string(), x: z.string() })),
});
const Header = z.looseObject({ alg: z.literal("EdDSA"), kid: z.string() });
const Claims = z.looseObject({
  iss: z.string(),
  sub: z.string().min(1),
  exp: z.number(),
  env: z.string(),
  email: z.string(),
  name: z.string().nullish(),
});

const bytes = (b64url: string): Uint8Array<ArrayBuffer> => {
  const raw = atob(b64url.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
};
const decode = (part: string): unknown => JSON.parse(new TextDecoder().decode(bytes(part)));

export async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomKey(size = 32): string {
  const raw = crypto.getRandomValues(new Uint8Array(size));
  return btoa(String.fromCharCode(...raw))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export const issuerOf = (apiUrl: string, project: string): string =>
  `${apiUrl}/api/v1/_svc/auth/id/${project}`;

/** Checks a Pluggie Auth access token against the environment's own published keys. */
export async function verifyUser(
  token: string,
  issuer: string,
  project: string,
  now: Date,
  fetchFn: Fetch,
): Promise<User> {
  const [head, body, signature, extra] = token.split(".");
  if (!head || !body || !signature || extra !== undefined) throw new OpsError("signed_out");
  let header: z.infer<typeof Header>;
  let claims: z.infer<typeof Claims>;
  try {
    header = Header.parse(decode(head));
    claims = Claims.parse(decode(body));
  } catch {
    throw new OpsError("signed_out", "malformed access token");
  }
  if (claims.iss !== issuer || claims.env !== project || claims.exp * 1000 <= now.getTime())
    throw new OpsError("signed_out", "access token not for this app or expired");
  const res = await fetchFn(`${issuer}/.well-known/jwks.json`);
  if (!res.ok) throw new OpsError("backend", `jwks answered ${res.status}`);
  const jwk = Jwks.parse(await res.json()).keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new OpsError("signed_out", "unknown signing key");
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x },
    { name: "Ed25519" },
    false,
    ["verify"],
  );
  const good = await crypto.subtle.verify(
    { name: "Ed25519" },
    key,
    bytes(signature),
    new TextEncoder().encode(`${head}.${body}`),
  );
  if (!good) throw new OpsError("signed_out", "bad signature");
  return { id: claims.sub, email: claims.email, name: claims.name ?? "" };
}

/** The member behind an Auth user, or null when they have not joined a workspace yet. */
export async function memberOf(gw: Gateway, user: User): Promise<Member | null> {
  const { rows } = await gw.query("members", {
    where: [{ field: "user_id", op: "eq", value: user.id }],
    limit: 1,
  });
  if (rows.length === 0) return null;
  const me = TABLES.members.parse(rows[0]);
  if (!me.active) throw new OpsError("not_allowed", "membership is switched off");
  const workspace = await gw.workspace(me.workspace);
  if (!workspace) throw new Error(`member ${me.id} points at a missing workspace`);
  return { me, workspace, store: new Store(gw, workspace.id) };
}

/** A demo visitor: the key opens one sample workspace that belongs to this visitor alone. */
export async function guestOf(
  gw: Gateway,
  session: Extract<SessionInput, { kind: "guest" }>,
  now: Date,
): Promise<Member> {
  const store = new Store(gw, session.workspace);
  const [workspace, people, hash] = await Promise.all([
    gw.workspace(session.workspace),
    store.list("members"),
    sha256(session.key),
  ]);
  if (!workspace || workspace.kind !== "demo" || workspace.guest_hash !== hash)
    throw new OpsError("demo_over");
  if (!workspace.expires_at || Date.parse(workspace.expires_at) <= now.getTime())
    throw new OpsError("demo_over");
  const me = people
    .filter((p) => p.role === session.as)
    .sort((a, b) => a.name.localeCompare(b.name))[0];
  if (!me) throw new Error(`demo workspace ${workspace.id} has no ${session.as}`);
  return { me, workspace, store };
}
