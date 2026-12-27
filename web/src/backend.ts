import { z } from "zod";
import type { Action, Answer, InputOf, OpenAction, OpenInputOf, OpenResultOf, ResultOf } from "../../core/api";
import { REASONS, type Reason } from "../../core/errors";
import type { SessionInput } from "../../core/session";
import type { Tokens } from "./cookies";

export type AnyAction = Action | OpenAction;
export type Input<A extends AnyAction> = A extends Action
  ? InputOf<A>
  : A extends OpenAction
    ? OpenInputOf<A>
    : never;
export type Result<A extends AnyAction> = A extends Action
  ? ResultOf<A>
  : A extends OpenAction
    ? OpenResultOf<A>
    : never;
export type Good<A extends AnyAction> = Extract<Answer<Result<A>>, { ok: true }>;

/** The backend refused, or could not be reached. */
export class CallError extends Error {
  override name = "CallError";
  constructor(
    readonly reason: Reason,
    readonly fields: string[] = [],
  ) {
    super(reason);
  }
}

const Envelope = z.union([
  z.object({ ok: z.literal(true), result: z.unknown(), viewer: z.unknown() }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(Object.keys(REASONS) as [Reason, ...Reason[]]),
    fields: z.array(z.string()).optional(),
  }),
]);

export interface BackendEnv {
  PLUGGIE_API_URL: string;
  PLUGGIE_TOKEN: string;
}

const PROJECT = "105a1f17-c9cf-4923-9fb7-72ca2eb00540";
const FUNCTION = "/api/v1/_fn/team-ops-api";
const TIDY = "/api/v1/_fn/team-ops-tidy";
const TIMEOUT_MS = 25_000;

async function send(url: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    console.error("the backend could not be reached", String(err));
    throw new CallError("backend");
  }
  const text = await response.text();
  if (!text) return { status: response.status, body: null };
  try {
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    console.error("the backend answered something that is not JSON", response.status);
    throw new CallError("backend");
  }
}

const json = (body: unknown, token?: string): RequestInit => ({
  method: "POST",
  headers: {
    "content-type": "application/json",
    accept: "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(body),
});

export async function callBackend<A extends AnyAction>(
  env: BackendEnv,
  session: SessionInput,
  action: A,
  input: Input<A>,
): Promise<Good<A>> {
  const out = await send(
    env.PLUGGIE_API_URL + FUNCTION,
    json({ session, action, input }, env.PLUGGIE_TOKEN),
  );
  const body = Envelope.safeParse(out.body);
  if (!body.success) {
    console.error("the function answered in an unknown shape", out.status);
    throw new CallError(out.status === 429 ? "busy" : "backend");
  }
  if (!body.data.ok) throw new CallError(body.data.reason, body.data.fields);
  // The function and this Worker are built from the same types and released together.
  return body.data as Good<A>;
}

/** Removes sample companies whose day is over and flags late jobs. */
export async function tidy(env: BackendEnv): Promise<void> {
  const out = await send(env.PLUGGIE_API_URL + TIDY, json({}, env.PLUGGIE_TOKEN));
  if (out.status !== 200) throw new Error(`the tidy function answered ${out.status}`);
}

/* Pluggie Auth: its public endpoints, called with no key. */

const Session = z.object({
  status: z.literal("signed_in"),
  accessToken: z.string(),
  expiresIn: z.number(),
  refreshToken: z.string(),
});
const Pending = z.object({ status: z.string() });
const Refusal = z.object({ code: z.string(), error: z.string().optional() });

export type AuthProblem =
  | "off"
  | "wrong"
  | "email_taken"
  | "weak_password"
  | "invalid"
  | "slow_down"
  | "extra_step"
  | "check_mail"
  | "backend";

export class AuthError extends Error {
  override name = "AuthError";
  constructor(readonly problem: AuthProblem) {
    super(problem);
  }
}

const PROBLEMS: Record<string, AuthProblem> = {
  E_AUTH_NOT_FOUND: "off",
  E_AUTH_METHOD_DISABLED: "off",
  E_AUTH_SIGN_UP_CLOSED: "off",
  E_AUTH_INVALID_CREDENTIALS: "wrong",
  E_AUTH_SESSION_INVALID: "wrong",
  E_AUTH_USER_DISABLED: "wrong",
  E_AUTH_EMAIL_TAKEN: "email_taken",
  E_AUTH_WEAK_PASSWORD: "weak_password",
  E_AUTH_INVALID_INPUT: "invalid",
  E_AUTH_LOCKED: "slow_down",
  E_AUTH_RATE_LIMITED: "slow_down",
  E_AUTH_EMAIL_NOT_VERIFIED: "check_mail",
};

async function auth(env: BackendEnv, path: string, body: unknown): Promise<Tokens> {
  let out: { status: number; body: unknown };
  try {
    out = await send(`${env.PLUGGIE_API_URL}/api/v1/_svc/auth/id/${PROJECT}${path}`, json(body));
  } catch {
    throw new AuthError("backend");
  }
  const session = Session.safeParse(out.body);
  if (session.success)
    return {
      access: session.data.accessToken,
      refresh: session.data.refreshToken,
      until: Date.now() + session.data.expiresIn * 1000,
    };
  const pending = Pending.safeParse(out.body);
  if (pending.success && out.status < 300)
    throw new AuthError(pending.data.status === "mfa_required" ? "extra_step" : "check_mail");
  const refusal = Refusal.safeParse(out.body);
  const problem = PROBLEMS[refusal.data?.code ?? ""] ?? "backend";
  console.error("sign-in service refused", path, out.status, refusal.data?.code ?? "");
  throw new AuthError(problem);
}

const OPEN_FOR_MS = 60_000;
let known: { open: boolean; until: number } | null = null;
/** Whether this project's sign-in service is switched on, asked at most once a minute. */
export async function authOpen(env: BackendEnv): Promise<boolean> {
  if (known && known.until > Date.now()) return known.open;
  const out = await send(`${env.PLUGGIE_API_URL}/api/v1/_svc/auth/id/${PROJECT}/.well-known/jwks.json`, {}).catch(
    () => null,
  );
  // Out of reach is not the same as switched off: the form then says so when it is sent.
  if (!out) return true;
  known = { open: out.status !== 404, until: Date.now() + OPEN_FOR_MS };
  return known.open;
}

export const signUp = (env: BackendEnv, input: { email: string; password: string; name: string }) =>
  auth(env, "/sign-up", input);
export const signIn = (env: BackendEnv, input: { email: string; password: string }) =>
  auth(env, "/sign-in", input);
export const refresh = (env: BackendEnv, refreshToken: string) =>
  auth(env, "/refresh", { refreshToken });

export async function signOut(env: BackendEnv, refreshToken: string): Promise<void> {
  await send(
    `${env.PLUGGIE_API_URL}/api/v1/_svc/auth/id/${PROJECT}/sign-out`,
    json({ refreshToken }),
  );
}
