import { z } from "zod";
import { demand, type Ctx, type Operation } from "./context";
import { deskOperations, inboxOf } from "./desk";
import { OpsError, type Reason } from "./errors";
import type { Fetch, Gateway } from "./gateway";
import { jobOperations } from "./jobs";
import { SessionInput, guestOf, issuerOf, memberOf, verifyUser, type Member, type User } from "./session";
import { startDemo } from "./sample";
import {
  WorkspaceInput,
  acceptInvite,
  openWorkspace,
  peekInvite,
  teamOperations,
} from "./team";
import { removeExpired } from "./tidy";
import { dayOf } from "./time";

/** Every member action, by name. The Worker takes its types from here. */
export const operations = { ...jobOperations, ...deskOperations, ...teamOperations };
export type Operations = typeof operations;
export type Action = keyof Operations;
export type InputOf<A extends Action> = z.input<Operations[A]["input"]>;
export type ResultOf<A extends Action> = Awaited<ReturnType<Operations[A]["run"]>>;

/** At most this many sample companies are made in an hour, whoever asks. */
export const DEMOS_PER_HOUR = 60;

const Code = z.strictObject({ code: z.string().min(16).max(128) });
const ContactInput = z.strictObject({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(200),
  company: z.string().trim().max(160).default(""),
  message: z.string().trim().min(10).max(3000),
});

interface Outer {
  gw: Gateway;
  now: Date;
  user: () => Promise<User>;
  after: (work: Promise<unknown>) => void;
}

const open = {
  "demo.start": {
    input: z.strictObject({}),
    run: async ({ gw, now, after }: Outer) => {
      const { rows } = await gw.query("workspaces", {
        where: [
          { field: "kind", op: "eq", value: "demo" },
          { field: "expires_at", op: "gt", value: new Date(now.getTime() + 23 * 3_600_000).toISOString() },
        ],
        limit: DEMOS_PER_HOUR,
      });
      if (rows.length >= DEMOS_PER_HOUR) throw new OpsError("busy", "hourly demo limit reached");
      after(removeExpired(gw, now, 2));
      return startDemo(gw, now, after);
    },
  },
  "workspace.open": {
    input: WorkspaceInput,
    run: async (o: Outer, input: z.output<typeof WorkspaceInput>) =>
      openWorkspace(o.gw, await o.user(), input, o.now),
  },
  "invites.peek": {
    input: Code,
    run: (o: Outer, input: z.output<typeof Code>) => peekInvite(o.gw, input.code, o.now),
  },
  "invites.accept": {
    input: Code.extend({ name: z.string().trim().min(1).max(120) }),
    run: async (o: Outer, input: { code: string; name: string }) =>
      acceptInvite(o.gw, await o.user(), input.code, input.name, o.now),
  },
  "contact.send": {
    input: ContactInput,
    run: async (o: Outer, input: z.output<typeof ContactInput>) => {
      await o.gw.create("contact_messages", { ...input, at: o.now.toISOString() });
      return {};
    },
  },
} as const;
export type OpenAction = keyof typeof open;
export type OpenInputOf<A extends OpenAction> = z.input<(typeof open)[A]["input"]>;
export type OpenResultOf<A extends OpenAction> = Awaited<ReturnType<(typeof open)[A]["run"]>>;

export interface Viewer {
  id: string;
  name: string;
  email: string;
  phone: string;
  skills: string;
  role: "manager" | "dispatcher" | "technician";
  company: string;
  demo: boolean;
  demo_ends: string | null;
  unread: number;
}
export type Answer<T> =
  | { ok: true; result: T; viewer: Viewer | null }
  | { ok: false; reason: Reason; fields?: string[] };

const Call = z.strictObject({
  session: SessionInput,
  action: z.string().max(64),
  input: z.unknown().optional(),
});

export interface Runtime {
  gw: Gateway;
  apiUrl: string;
  project: string;
  now: Date;
  fetchFn: Fetch;
  after: (work: Promise<unknown>) => void;
}

async function memberFor(rt: Runtime, session: SessionInput): Promise<Member> {
  if (session.kind === "none") throw new OpsError("signed_out");
  if (session.kind === "guest") return guestOf(rt.gw, session, rt.now);
  const member = await memberOf(rt.gw, await userFor(rt, session));
  if (!member) throw new OpsError("no_workspace");
  return member;
}

function userFor(rt: Runtime, session: SessionInput): Promise<User> {
  if (session.kind !== "user") throw new OpsError("signed_out");
  return verifyUser(
    session.accessToken,
    issuerOf(rt.apiUrl, rt.project),
    rt.project,
    rt.now,
    rt.fetchFn,
  );
}

/** What the caller sent was refused. A bad answer from the platform stays a plain ZodError. */
class InputError extends Error {
  override name = "InputError";
  constructor(readonly fields: string[]) {
    super(`invalid input: ${fields.join(", ")}`);
  }
}

function checked<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const out = schema.safeParse(input);
  if (out.success) return out.data;
  throw new InputError([...new Set(out.error.issues.map((i) => String(i.path[0] ?? "")).filter(Boolean))]);
}

async function run(rt: Runtime, body: unknown): Promise<Answer<unknown>> {
  const call = checked(Call, body);
  if (Object.hasOwn(open, call.action)) {
    const op = open[call.action as OpenAction] as {
      input: z.ZodType;
      run: (o: Outer, input: unknown) => Promise<unknown>;
    };
    const input = checked(op.input, call.input ?? {});
    const outer: Outer = {
      gw: rt.gw,
      now: rt.now,
      after: rt.after,
      user: () => userFor(rt, call.session),
    };
    return { ok: true, result: await op.run(outer, input), viewer: null };
  }
  if (!Object.hasOwn(operations, call.action)) throw new OpsError("invalid", "unknown action");
  const op = operations[call.action as Action] as unknown as Operation<z.ZodType, unknown>;
  const { me, workspace, store } = await memberFor(rt, call.session);
  const ctx: Ctx = {
    gw: rt.gw,
    store,
    me,
    workspace,
    now: rt.now,
    today: dayOf(rt.now),
    after: rt.after,
  };
  if (op.needs) demand(ctx, op.needs);
  const input = checked(op.input, call.input ?? {});
  const [result, box] = await Promise.all([op.run(ctx, input), inboxOf(ctx, 1)]);
  return {
    ok: true,
    result,
    viewer: {
      id: me.id,
      name: me.name,
      email: me.email,
      phone: me.phone,
      skills: me.skills,
      role: me.role,
      company: workspace.name,
      demo: workspace.kind === "demo",
      demo_ends: workspace.expires_at,
      unread: box.unread,
    },
  };
}

/** Runs one call and never lets a platform message out: the caller gets a reason, the log the rest. */
export async function answer(
  rt: Runtime,
  body: unknown,
): Promise<{ status: number; body: Answer<unknown> }> {
  try {
    return { status: 200, body: await run(rt, body) };
  } catch (err) {
    if (err instanceof OpsError)
      return { status: err.status, body: { ok: false, reason: err.reason } };
    if (err instanceof InputError)
      return { status: 422, body: { ok: false, reason: "invalid", fields: err.fields } };
    console.error("team-ops-api failed", err);
    return { status: 503, body: { ok: false, reason: "backend" } };
  }
}
