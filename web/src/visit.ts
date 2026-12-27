import { z } from "zod";
import type { Viewer } from "../../core/api";
import type { SessionInput } from "../../core/session";
import {
  AuthError,
  CallError,
  callBackend,
  refresh,
  type AnyAction,
  type Good,
  type Input,
} from "./backend";
import {
  DAY,
  FLASH,
  GUEST,
  USER,
  decode,
  dropCookie,
  readFlash,
  readGuest,
  readTokens,
  setCookie,
  type Flash,
  type Guest,
  type Tokens,
} from "./cookies";

interface Limit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
const limiter = z.custom<Limit>(
  (v) => typeof v === "object" && v !== null && "limit" in v,
  "a rate limit binding is missing",
);
export const Env = z.object({
  PLUGGIE_API_URL: z.url(),
  PLUGGIE_TOKEN: z.string().min(1),
  /** Whether the project's sign-in service is on; the site offers accounts only then. */
  ACCOUNTS: z.enum(["open", "closed"]),
  DEMO_LIMIT: limiter,
  AUTH_LIMIT: limiter,
  WRITE_LIMIT: limiter,
});
export type Env = z.infer<typeof Env>;

export type Theme = "system" | "light" | "dark";
const AccountClaims = z.object({ name: z.string().optional() });
const REFRESH_DAYS = 30;
/** Renewed a little early, so a token never runs out on its way to the backend. */
const EARLY_MS = 30_000;

/** One request: who is asking, what they may call, and the cookies the answer will carry. */
export class Visit {
  readonly url: URL;
  readonly guest: Guest | null;
  readonly theme: Theme;
  readonly flash: Flash | null;
  readonly now = new Date();
  viewer: Viewer | null = null;
  private tokens: Tokens | null;
  private renewing: Promise<Tokens> | null = null;
  private readonly cookies: string[] = [];

  constructor(
    readonly request: Request,
    readonly env: Env,
  ) {
    this.url = new URL(request.url);
    this.guest = readGuest(request);
    this.tokens = readTokens(request);
    this.flash = readFlash(request);
    const theme = /(?:^|; )tb-theme=(light|dark)(?:;|$)/.exec(request.headers.get("cookie") ?? "")?.[1];
    this.theme = (theme as Theme | undefined) ?? "system";
    if (this.flash) this.cookies.push(dropCookie(FLASH));
  }

  get accountsOpen(): boolean {
    return this.env.ACCOUNTS === "open";
  }
  get signedIn(): boolean {
    return this.guest !== null || this.tokens !== null;
  }
  get hasAccount(): boolean {
    return this.tokens !== null;
  }
  /** The name on the account, to fill in a form. The backend checks the token itself. */
  get accountName(): string {
    const payload = this.tokens?.access.split(".")[1];
    if (!payload) return "";
    return AccountClaims.safeParse(decode(payload)).data?.name ?? "";
  }
  get refreshToken(): string | null {
    return this.tokens?.refresh ?? null;
  }
  get wantsJson(): boolean {
    return this.request.headers.get("accept") === "application/json";
  }

  startGuest(guest: Guest): void {
    this.cookies.push(setCookie(GUEST, guest, DAY));
  }
  leaveGuest(): void {
    this.cookies.push(dropCookie(GUEST));
  }
  startSession(tokens: Tokens): void {
    this.tokens = tokens;
    this.cookies.push(setCookie(USER, tokens, REFRESH_DAYS * DAY), dropCookie(GUEST));
  }
  endSession(): void {
    this.tokens = null;
    this.cookies.push(dropCookie(USER));
  }
  note(text: string, bad = false): void {
    this.cookies.push(setCookie(FLASH, { text, bad }, 20));
  }
  setTheme(theme: Theme): void {
    this.cookies.push(
      `tb-theme=${theme}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${theme === "system" ? 0 : 365 * DAY}`,
    );
  }

  private async fresh(tokens: Tokens): Promise<Tokens> {
    if (tokens.until - EARLY_MS > Date.now()) return tokens;
    this.renewing ??= refresh(this.env, tokens.refresh).then((next) => {
      this.tokens = next;
      this.cookies.push(setCookie(USER, next, REFRESH_DAYS * DAY));
      return next;
    });
    try {
      return await this.renewing;
    } catch (err) {
      if (err instanceof AuthError && err.problem === "wrong") {
        this.endSession();
        throw new CallError("signed_out");
      }
      throw new CallError("backend");
    }
  }

  private async session(account: boolean): Promise<SessionInput> {
    if (this.guest && !account) return { kind: "guest", ...this.guest };
    if (!this.tokens) return { kind: "none" };
    return { kind: "user", accessToken: (await this.fresh(this.tokens)).access };
  }

  /** Calls the backend as this visitor. `account` skips an open sample company. */
  async call<A extends AnyAction>(action: A, input: Input<A>, account = false): Promise<Good<A>["result"]> {
    const out = await callBackend(this.env, await this.session(account), action, input);
    if (out.viewer) this.viewer = out.viewer;
    return out.result;
  }

  /** False when this address has done it too often in the last minute. */
  async within(limit: "DEMO_LIMIT" | "AUTH_LIMIT" | "WRITE_LIMIT"): Promise<boolean> {
    const key = this.request.headers.get("cf-connecting-ip") ?? "local";
    return (await this.env[limit].limit({ key })).success;
  }

  answer(body: string | null, status: number, headers: Record<string, string>): Response {
    const response = new Response(body, { status, headers });
    for (const cookie of this.cookies) response.headers.append("set-cookie", cookie);
    return response;
  }
  go(path: string): Response {
    return this.answer(null, 303, { location: path, "cache-control": "no-store" });
  }
  json(body: unknown, status = 200): Response {
    return this.answer(JSON.stringify(body), status, {
      "content-type": "application/json",
      "cache-control": "no-store",
    });
  }
}
