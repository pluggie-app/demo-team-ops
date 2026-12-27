import { z } from "zod";
import { OpsError } from "./errors";
import type { Gateway, Store } from "./gateway";
import type { ActivityKind, RowOf, WorkspaceRow } from "./model";
import { can, type Permission } from "./roles";
import { dayOf } from "./time";

export type Me = RowOf<"members">;

/** What every member operation gets: who asks, and only their own workspace's rows. */
export interface Ctx {
  gw: Gateway;
  store: Store;
  me: Me;
  workspace: WorkspaceRow;
  now: Date;
  today: string;
  /** Work that may finish after the answer; a failure is logged, never shown as the action's. */
  after: (work: Promise<unknown>) => void;
}

export interface Operation<I extends z.ZodType, O> {
  input: I;
  needs?: Permission;
  run: (ctx: Ctx, input: z.output<I>) => Promise<O>;
}

export function operation<I extends z.ZodType, O>(op: Operation<I, O>): Operation<I, O> {
  return op;
}

export function demand(ctx: Pick<Ctx, "me">, permission: Permission): void {
  if (!can(ctx.me.role, permission)) throw new OpsError("not_allowed", `needs ${permission}`);
}

export const Id = z.string().min(1).max(64);
export const Line = z.string().trim().min(1).max(160);
export const Para = z.string().trim().max(2000).default("");
export const Day = z.iso.date();
export const None = z.strictObject({});

export async function record(
  ctx: Pick<Ctx, "store" | "me" | "now">,
  action: ActivityKind,
  subject: string,
  label: string,
  detail = "",
): Promise<void> {
  await ctx.store.create("activity", {
    actor: ctx.me.id,
    action,
    subject,
    label: label.slice(0, 200),
    detail: detail.slice(0, 2000),
    at: ctx.now.toISOString(),
  });
}

/** One in-app message per person. The inbox key is the member's id, not their Auth id. */
export async function tell(
  gw: Gateway,
  template: string,
  members: readonly string[],
  variables: Record<string, string>,
  key: string,
): Promise<void> {
  await Promise.all(
    members.map((id) =>
      gw.service("POST", "notify/send", {
        template,
        to: { userId: id },
        variables,
        idempotencyKey: `${key}:${id}`,
      }),
    ),
  );
}

export const today = dayOf;
