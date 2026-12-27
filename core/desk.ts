import { z } from "zod";
import { Day, Id, Line, None, Para, operation, record, tell, type Ctx } from "./context";
import { OpsError } from "./errors";
import { scoped, unique } from "./gateway";
import { byTime, card, deciders, names, readable } from "./jobs";
import { KIT_STATES, SLOTS, type RowOf } from "./model";
import { can, canDecide } from "./roles";
import { addDays, mondayOf } from "./time";

const Inbox = z.object({
  items: z.array(
    z.looseObject({
      id: z.string(),
      title: z.string().nullish(),
      body: z.string().nullish(),
      link: z.string().nullish(),
      readAt: z.string().nullish(),
      createdAt: z.string(),
    }),
  ),
  unread: z.number(),
});

export async function inboxOf(ctx: Pick<Ctx, "gw" | "me">, limit: number) {
  return Inbox.parse(
    await ctx.gw.service("GET", `notify/inbox/${encodeURIComponent(ctx.me.id)}?limit=${limit}`),
  );
}

const shiftView = (s: RowOf<"shifts">) => ({
  id: s.id,
  member: s.member,
  day: s.day ?? "",
  slot: s.slot,
  note: s.note,
});

const requestView = (ctx: Ctx, r: RowOf<"requests">, people: Map<string, { name: string }>) => ({
  id: r.id,
  kind: r.kind,
  summary: r.summary,
  amount: r.amount,
  job: r.job,
  who: people.get(r.requested_by)?.name ?? "Someone who left",
  own: r.requested_by === ctx.me.id,
  state: r.state,
  decided_by: people.get(r.decided_by)?.name ?? "",
  note: r.note,
  at: r.at,
  may_decide: r.state === "pending" && canDecide(ctx.me, r),
});

const low = (i: { quantity: number; reorder_level: number }): boolean =>
  i.quantity <= i.reorder_level;

export const deskOperations = {
  today: operation({
    input: None,
    run: async (ctx) => {
      const wide = can(ctx.me.role, "jobs.see_all");
      const [jobs, n, shifts, requests, stock] = await Promise.all([
        readable(ctx),
        names(ctx),
        ctx.store.list("shifts", {
          where: [
            { field: "day", op: "gte", value: ctx.today },
            { field: "day", op: "lt", value: addDays(ctx.today, 1) },
          ],
        }),
        ctx.store.list("requests", { where: [{ field: "state", op: "eq", value: "pending" }] }),
        wide ? ctx.store.list("stock_items") : [],
      ]);
      const cards = jobs.map((j) => card(ctx, j, n)).sort(byTime);
      const open = cards.filter((j) => j.state !== "done");
      return {
        today: ctx.today,
        jobs: cards.filter((j) => j.day === ctx.today),
        late: open.filter((j) => j.late),
        next: open.filter((j) => j.day !== null && j.day > ctx.today).slice(0, 5),
        unassigned: open.filter((j) => j.assignee === null || j.day === null),
        done_today: jobs.filter((j) => j.state === "done" && (j.finished_at ?? "").startsWith(ctx.today)).length,
        crew: [...n.people.values()]
          .filter((p) => p.role === "technician" && (wide || p.id === ctx.me.id))
          .map((p) => ({
            ...p,
            slots: SLOTS.filter((slot) => shifts.some((s) => s.member === p.id && s.slot === slot)),
            on: cards.find((j) => j.assignee?.id === p.id && j.state === "in_progress") ?? null,
          })),
        requests: requests
          .map((r) => requestView(ctx, r, n.people))
          .filter((r) => r.may_decide || r.own),
        low_stock: stock.filter(low),
        setup: { sites: n.sites.size, jobs: cards.length, people: n.people.size },
      };
    },
  }),

  "sites.list": operation({
    input: None,
    needs: "jobs.see_all",
    run: async (ctx) => {
      const [sites, jobs] = await Promise.all([ctx.store.list("sites"), readable(ctx)]);
      return {
        sites: sites
          .map((s) => {
            const here = jobs.filter((j) => j.site_id === s.id);
            return {
              ...s,
              open: here.filter((j) => j.state !== "done").length,
              total: here.length,
            };
          })
          .sort((a, b) => a.client.localeCompare(b.client)),
      };
    },
  }),

  "sites.save": operation({
    input: z.strictObject({
      id: z.string().max(64).default(""),
      client: Line,
      name: Line,
      address: Para,
      contact: Para,
      phone: Para,
      access_notes: Para,
    }),
    needs: "sites.edit",
    run: async (ctx, { id, ...fields }) => {
      if (id) await ctx.store.update("sites", id, fields);
      const saved = id || (await ctx.store.create("sites", fields));
      await record(ctx, id ? "site.changed" : "site.created", `site:${saved}`, `${fields.client}, ${fields.name}`);
      return { id: saved };
    },
  }),

  "shifts.week": operation({
    input: z.strictObject({ week: Day.nullable().default(null) }),
    run: async (ctx, input) => {
      const from = mondayOf(input.week ?? ctx.today);
      const wide = can(ctx.me.role, "jobs.see_all");
      const [members, shifts] = await Promise.all([
        ctx.store.members(),
        ctx.store.list("shifts", {
          where: [
            { field: "day", op: "gte", value: from },
            { field: "day", op: "lt", value: addDays(from, 7) },
          ],
        }),
      ]);
      const people = members
        .filter((m) => m.active && (wide ? m.role === "technician" : m.id === ctx.me.id))
        .map((m) => ({ id: m.id, name: m.name, role: m.role, skills: m.skills }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const shown = new Set(people.map((p) => p.id));
      return {
        from,
        today: ctx.today,
        days: Array.from({ length: 7 }, (_, i) => addDays(from, i)),
        people,
        shifts: shifts.filter((s) => shown.has(s.member)).map(shiftView),
        may_plan: can(ctx.me.role, "shifts.plan"),
      };
    },
  }),

  "shifts.book": operation({
    input: z.strictObject({ member: Id, day: Day, slot: z.enum(SLOTS), note: Para }),
    needs: "shifts.plan",
    run: async (ctx, input) => {
      const member = await ctx.store.get("members", input.member);
      if (!member.active) throw new OpsError("invalid");
      // The unique key makes a double booking impossible, even from two browsers at once.
      const id = await unique(
        ctx.store.create("shifts", {
          ...input,
          key: scoped(ctx.workspace.id, `${input.member}:${input.day}:${input.slot}`),
        }),
        "slot_taken",
      );
      await record(ctx, "shift.booked", `member:${member.id}`, member.name, `${input.day} ${input.slot}`);
      if (member.id !== ctx.me.id)
        ctx.after(
          tell(ctx.gw, "shift-planned", [member.id], { day: input.day, slot: input.slot }, `shift:${id}`),
        );
      return { id };
    },
  }),

  "shifts.cancel": operation({
    input: z.strictObject({ id: Id }),
    needs: "shifts.plan",
    run: async (ctx, input) => {
      const shift = await ctx.store.get("shifts", input.id);
      const member = await ctx.store.get("members", shift.member);
      await ctx.store.remove("shifts", shift.id);
      await record(ctx, "shift.cancelled", `member:${member.id}`, member.name, `${shift.day} ${shift.slot}`);
      return { id: shift.id };
    },
  }),

  "stock.list": operation({
    input: None,
    run: async (ctx) => {
      const [stock, kit, n] = await Promise.all([
        ctx.store.list("stock_items"),
        ctx.store.list("equipment_items"),
        names(ctx),
      ]);
      return {
        stock: stock
          .map((i) => ({ ...i, low: low(i) }))
          .sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name)),
        kit: kit
          .map((k) => ({
            ...k,
            holder_name: n.people.get(k.holder)?.name ?? "",
            mine: k.holder === ctx.me.id,
            service_late: k.service_due !== null && k.service_due < ctx.today,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        may_edit: can(ctx.me.role, "stock.edit"),
      };
    },
  }),

  "stock.add": operation({
    input: z.strictObject({
      sku: z.string().trim().min(1).max(40),
      name: Line,
      quantity: z.number().int().min(0).max(100_000),
      reorder_level: z.number().int().min(0).max(100_000),
      location: Para,
    }),
    needs: "stock.edit",
    run: async (ctx, input) => {
      const id = await unique(
        ctx.store.create("stock_items", { ...input, key: scoped(ctx.workspace.id, input.sku) }),
        "taken",
      );
      await record(ctx, "stock.added", `stock:${id}`, input.name, `${input.quantity} on hand`);
      return { id };
    },
  }),

  "stock.adjust": operation({
    input: z.strictObject({
      id: Id,
      by: z
        .number()
        .int()
        .min(-1000)
        .max(1000)
        .refine((n) => n !== 0),
    }),
    run: async (ctx, input) => {
      const item = await ctx.store.get("stock_items", input.id);
      const quantity = item.quantity + input.by;
      if (quantity < 0) throw new OpsError("not_enough_stock");
      await ctx.gw.update("stock_items", item.id, { quantity });
      await record(
        ctx,
        "stock.adjusted",
        `stock:${item.id}`,
        item.name,
        `${input.by > 0 ? "+" : "−"}${Math.abs(input.by)}, now ${quantity}`,
      );
      return { quantity, low: low({ ...item, quantity }) };
    },
  }),

  "kit.add": operation({
    input: z.strictObject({
      tag: z.string().trim().min(1).max(40),
      name: Line,
      service_due: Day.nullable().default(null),
    }),
    needs: "stock.edit",
    run: async (ctx, input) => {
      const id = await unique(
        ctx.store.create("equipment_items", {
          ...input,
          state: "available",
          key: scoped(ctx.workspace.id, input.tag),
        }),
        "taken",
      );
      await record(ctx, "kit.added", `kit:${id}`, `${input.tag} ${input.name}`);
      return { id };
    },
  }),

  "kit.move": operation({
    input: z.strictObject({ id: Id, state: z.enum(KIT_STATES) }),
    run: async (ctx, input) => {
      const kit = await ctx.store.get("equipment_items", input.id);
      const desk = can(ctx.me.role, "stock.edit");
      if (input.state === "checked_out" && kit.state !== "available") throw new OpsError("wrong_state");
      if (!desk && kit.state === "checked_out" && kit.holder !== ctx.me.id)
        throw new OpsError("not_allowed");
      if (!desk && kit.state === "in_repair") throw new OpsError("not_allowed");
      await ctx.gw.update("equipment_items", kit.id, {
        state: input.state,
        holder: input.state === "checked_out" ? ctx.me.id : "",
      });
      await record(ctx, "kit.moved", `kit:${kit.id}`, `${kit.tag} ${kit.name}`, `${kit.state}>${input.state}`);
      return { id: kit.id };
    },
  }),

  "requests.list": operation({
    input: None,
    run: async (ctx) => {
      const own = can(ctx.me.role, "requests.decide")
        ? []
        : [{ field: "requested_by", op: "eq" as const, value: ctx.me.id }];
      const [rows, n] = await Promise.all([
        ctx.store.list("requests", {
          where: own,
          orderBy: { field: "at", dir: "desc" },
          limit: 100,
        }),
        names(ctx),
      ]);
      return { requests: rows.map((r) => requestView(ctx, r, n.people)) };
    },
  }),

  "requests.make": operation({
    input: z.strictObject({
      kind: z.enum(["purchase", "time_off"]),
      summary: Line,
      amount: z.number().min(0).max(100_000).default(0),
    }),
    run: async (ctx, input) => {
      const id = await ctx.store.create("requests", {
        ...input,
        amount: input.kind === "purchase" ? input.amount : 0,
        requested_by: ctx.me.id,
        state: "pending",
        at: ctx.now.toISOString(),
      });
      await record(ctx, "request.made", `request:${id}`, input.summary);
      ctx.after(
        deciders(ctx).then((ids) =>
          tell(ctx.gw, "request-made", ids, { who: ctx.me.name, summary: input.summary }, `request:${id}`),
        ),
      );
      return { id };
    },
  }),

  "requests.decide": operation({
    input: z.strictObject({ id: Id, approve: z.boolean(), note: Para }),
    needs: "requests.decide",
    run: async (ctx, input) => {
      const request = await ctx.store.get("requests", input.id);
      if (request.state !== "pending") throw new OpsError("already_decided");
      if (!canDecide(ctx.me, request)) throw new OpsError("not_allowed");
      const state = input.approve ? "approved" : "rejected";
      await ctx.gw.update("requests", request.id, {
        state,
        decided_by: ctx.me.id,
        note: input.note,
      });
      if (request.kind === "sign_off" && request.job) {
        const job = await ctx.store.get("work_orders", request.job);
        if (job.state === "review")
          await ctx.gw.update("work_orders", job.id, {
            state: input.approve ? "done" : "in_progress",
            ...(input.approve ? { finished_at: ctx.now.toISOString() } : {}),
          });
        await record(ctx, input.approve ? "request.approved" : "request.rejected", `job:${job.id}`, request.summary, input.note);
      } else {
        await record(ctx, input.approve ? "request.approved" : "request.rejected", `request:${request.id}`, request.summary, input.note);
      }
      if (request.requested_by !== ctx.me.id)
        ctx.after(
          tell(
            ctx.gw,
            "request-decided",
            [request.requested_by],
            { summary: request.summary, decision: state, note: input.note },
            `decided:${request.id}`,
          ),
        );
      return { id: request.id, state };
    },
  }),

  "inbox.list": operation({
    input: None,
    run: async (ctx) => {
      const box = await inboxOf(ctx, 50);
      return {
        unread: box.unread,
        items: box.items.map((i) => ({
          id: i.id,
          title: i.title ?? "",
          body: i.body ?? "",
          link: i.link?.startsWith("/app") ? i.link : null,
          read: Boolean(i.readAt),
          at: i.createdAt,
        })),
      };
    },
  }),

  "inbox.read": operation({
    input: z.strictObject({ ids: z.array(Id).max(50).optional() }),
    run: async (ctx, input) => {
      await ctx.gw.service("POST", `notify/inbox/${encodeURIComponent(ctx.me.id)}/read`, input);
      return {};
    },
  }),

  "audit.list": operation({
    input: z.strictObject({
      page: z.number().int().min(0).max(1000).default(0),
      actor: z.string().max(64).default(""),
    }),
    needs: "audit.read",
    run: async (ctx, input) => {
      const size = 40;
      const [rows, n] = await Promise.all([
        ctx.store.list("activity", {
          where: input.actor ? [{ field: "actor", op: "eq", value: input.actor }] : [],
          orderBy: { field: "at", dir: "desc" },
          limit: size + 1,
          offset: input.page * size,
        }),
        names(ctx),
      ]);
      return {
        rows: rows.slice(0, size).map((a) => ({
          id: a.id,
          who: n.people.get(a.actor)?.name ?? "Tailboard",
          action: a.action,
          subject: a.subject,
          label: a.label,
          detail: a.detail,
          at: a.at,
        })),
        people: [...n.people.values()],
        page: input.page,
        more: rows.length > size,
      };
    },
  }),
};
