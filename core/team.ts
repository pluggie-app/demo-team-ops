import { z } from "zod";
import { Id, Line, None, Para, operation, record, type Ctx } from "./context";
import { OpsError } from "./errors";
import { Store, type Gateway } from "./gateway";
import { TABLES, TRADES, type RowOf } from "./model";
import { ROLES, type Role } from "./roles";
import { memberOf, randomKey, sha256, type User } from "./session";

const INVITE_DAYS = 7;

async function keepsManager(ctx: Ctx, leaving: RowOf<"members">): Promise<void> {
  const members = await ctx.store.list("members");
  const left = members.some((m) => m.active && m.role === "manager" && m.id !== leaving.id);
  if (!left) throw new OpsError("last_manager");
}

export const teamOperations = {
  "team.list": operation({
    input: None,
    run: async (ctx) => {
      const boss = ctx.me.role === "manager";
      const [members, invites] = await Promise.all([
        ctx.store.list("members"),
        boss ? ctx.store.list("invites") : [],
      ]);
      return {
        members: members
          .map((m) => ({
            id: m.id,
            name: m.name,
            role: m.role,
            skills: m.skills,
            email: m.email,
            phone: m.phone,
            active: m.active,
            me: m.id === ctx.me.id,
          }))
          .sort(
            (a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.name.localeCompare(b.name),
          ),
        invites: invites
          .filter((i) => !i.accepted_by && (i.expires_at ?? "") > ctx.now.toISOString())
          .map((i) => ({ id: i.id, role: i.role, expires_at: i.expires_at })),
        may_edit: boss,
        may_invite: boss && ctx.workspace.kind === "live",
      };
    },
  }),

  "team.change": operation({
    input: z.strictObject({ id: Id, role: z.enum(ROLES), active: z.boolean() }),
    needs: "team.edit",
    run: async (ctx, input) => {
      const member = await ctx.store.get("members", input.id);
      if (member.role === "manager" && member.active && (input.role !== "manager" || !input.active))
        await keepsManager(ctx, member);
      await ctx.gw.update("members", member.id, { role: input.role, active: input.active });
      const detail = [
        ...(member.role !== input.role ? [`${member.role}>${input.role}`] : []),
        ...(member.active !== input.active ? [input.active ? "switched on" : "switched off"] : []),
      ].join(", ");
      await record(ctx, "member.changed", `member:${member.id}`, member.name, detail);
      return { id: member.id };
    },
  }),

  "invites.create": operation({
    input: z.strictObject({ role: z.enum(ROLES) }),
    needs: "team.edit",
    run: async (ctx, input) => {
      if (ctx.workspace.kind === "demo") throw new OpsError("demo_only");
      const code = randomKey(24);
      const id = await ctx.store.create("invites", {
        code_hash: await sha256(code),
        role: input.role,
        invited_by: ctx.me.id,
        expires_at: new Date(ctx.now.getTime() + INVITE_DAYS * 86_400_000).toISOString(),
      });
      await record(ctx, "invite.created", `invite:${id}`, `Invite for a ${input.role}`);
      return { code, days: INVITE_DAYS };
    },
  }),

  "invites.revoke": operation({
    input: z.strictObject({ id: Id }),
    needs: "team.edit",
    run: async (ctx, input) => {
      await ctx.store.remove("invites", input.id);
      return { id: input.id };
    },
  }),

  "account.update": operation({
    input: z.strictObject({ name: Line, phone: Para, skills: Para }),
    run: async (ctx, input) => {
      await ctx.gw.update("members", ctx.me.id, input);
      return { id: ctx.me.id };
    },
  }),

  "workspace.rename": operation({
    input: z.strictObject({ name: Line }),
    needs: "team.edit",
    run: async (ctx, input) => {
      await ctx.gw.update("workspaces", ctx.workspace.id, { name: input.name });
      return { name: input.name };
    },
  }),
};

export const WorkspaceInput = z.strictObject({
  company: Line,
  trade: z.enum(TRADES),
  name: Line,
});

async function join(
  gw: Gateway,
  workspace: string,
  user: User,
  name: string,
  role: Role,
  now: Date,
  action: "workspace.created" | "member.joined",
  label: string,
): Promise<string> {
  const store = new Store(gw, workspace);
  const id = await store.create("members", {
    user_id: user.id,
    name,
    email: user.email,
    role,
    active: true,
  });
  await store.create("activity", {
    actor: id,
    action,
    subject: `member:${id}`,
    label,
    detail: "",
    at: now.toISOString(),
  });
  return id;
}

/** A new sign-up gets an empty workspace of their own, as its manager. */
export async function openWorkspace(
  gw: Gateway,
  user: User,
  input: z.output<typeof WorkspaceInput>,
  now: Date,
): Promise<{ workspace: string }> {
  if (await memberOf(gw, user)) throw new OpsError("already_member");
  const workspace = await gw.create("workspaces", {
    name: input.company,
    trade: input.trade,
    kind: "live",
  });
  await join(gw, workspace, user, input.name, "manager", now, "workspace.created", input.company);
  return { workspace };
}

async function openInvite(gw: Gateway, code: string, now: Date): Promise<RowOf<"invites">> {
  const { rows } = await gw.query("invites", {
    where: [{ field: "code_hash", op: "eq", value: await sha256(code) }],
    limit: 1,
  });
  if (rows.length === 0) throw new OpsError("invite_used");
  const invite = TABLES.invites.parse(rows[0]);
  if (invite.accepted_by || !invite.expires_at || Date.parse(invite.expires_at) <= now.getTime())
    throw new OpsError("invite_used");
  return invite;
}

export async function peekInvite(
  gw: Gateway,
  code: string,
  now: Date,
): Promise<{ company: string; role: Role }> {
  const invite = await openInvite(gw, code, now);
  const workspace = await gw.workspace(invite.workspace);
  if (!workspace) throw new OpsError("invite_used");
  return { company: workspace.name, role: invite.role };
}

export async function acceptInvite(
  gw: Gateway,
  user: User,
  code: string,
  name: string,
  now: Date,
): Promise<{ workspace: string }> {
  const invite = await openInvite(gw, code, now);
  if (await memberOf(gw, user)) throw new OpsError("already_member");
  await gw.update("invites", invite.id, { accepted_by: user.id });
  await join(gw, invite.workspace, user, name, invite.role, now, "member.joined", name);
  return { workspace: invite.workspace };
}
