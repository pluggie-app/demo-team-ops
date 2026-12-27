import { z } from "zod";
import { Day, Id, Line, None, Para, operation, record, tell, type Ctx } from "./context";
import { OpsError } from "./errors";
import { GatewayError, scoped, unique } from "./gateway";
import {
  JOB_STATES,
  MOVES,
  PRIORITIES,
  type ChecklistItem,
  type JobState,
  type Photo,
  type RowOf,
} from "./model";
import { can } from "./roles";
import { addDays, clockOf, spokenDay } from "./time";

type JobRow = RowOf<"work_orders">;

export interface Person {
  id: string;
  name: string;
  role: string;
}
export interface Site {
  id: string;
  client: string;
  name: string;
  address: string;
}
export interface JobCard {
  id: string;
  number: string;
  title: string;
  state: JobState;
  priority: string;
  day: string | null;
  start: string;
  hours: number;
  assignee: Person | null;
  site: Site | null;
  done: number;
  steps: number;
  late: boolean;
  needs_sign_off: boolean;
  /** Whether the person asking may move this job. */
  mine: boolean;
}

export const jobNumber = (seq: number): string => `TB-${seq}`;
const FIRST_NUMBER = 1001;
export const MAX_PHOTOS = 12;

export const isLate = (job: Pick<JobRow, "state" | "day">, today: string): boolean =>
  job.state !== "done" && job.day !== null && job.day < today;

export interface Names {
  people: Map<string, Person>;
  sites: Map<string, Site>;
}

export async function names(ctx: Ctx): Promise<Names> {
  const [members, sites] = await Promise.all([ctx.store.list("members"), ctx.store.list("sites")]);
  return {
    people: new Map(members.map((m) => [m.id, { id: m.id, name: m.name, role: m.role }])),
    sites: new Map(
      sites.map((s) => [
        s.id,
        { id: s.id, client: s.client, name: s.name, address: s.address },
      ]),
    ),
  };
}

const mayWork = (ctx: Ctx, job: JobRow): boolean =>
  can(ctx.me.role, "jobs.plan") || job.assignee === ctx.me.id;

export function card(ctx: Ctx, job: JobRow, n: Names): JobCard {
  return {
    id: job.id,
    number: jobNumber(job.seq),
    title: job.title,
    state: job.state,
    priority: job.priority,
    day: job.day,
    start: job.start,
    hours: job.hours,
    assignee: n.people.get(job.assignee) ?? null,
    site: n.sites.get(job.site_id) ?? null,
    done: job.checklist.filter((c) => c.done).length,
    steps: job.checklist.length,
    late: isLate(job, ctx.today),
    needs_sign_off: job.needs_sign_off,
    mine: mayWork(ctx, job),
  };
}

const RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
export const byTime = (a: JobCard, b: JobCard): number =>
  (a.day ?? "9999").localeCompare(b.day ?? "9999") ||
  (a.start || "99").localeCompare(b.start || "99") ||
  (RANK[a.priority] ?? 9) - (RANK[b.priority] ?? 9);

/** A technician's reads are narrowed here, in the query, so no caller can forget it. */
export async function readable(ctx: Ctx, where: { from?: string; to?: string } = {}) {
  return ctx.store.list("work_orders", {
    where: [
      ...(can(ctx.me.role, "jobs.see_all")
        ? []
        : [{ field: "assignee", op: "eq" as const, value: ctx.me.id }]),
      ...(where.from ? [{ field: "day", op: "gte" as const, value: where.from }] : []),
      ...(where.to ? [{ field: "day", op: "lt" as const, value: addDays(where.to, 1) }] : []),
    ],
  });
}

async function openJob(ctx: Ctx, id: string): Promise<JobRow> {
  const job = await ctx.store.get("work_orders", id);
  if (!can(ctx.me.role, "jobs.see_all") && job.assignee !== ctx.me.id)
    throw new OpsError("not_found");
  return job;
}

async function workJob(ctx: Ctx, id: string): Promise<JobRow> {
  const job = await openJob(ctx, id);
  if (!mayWork(ctx, job)) throw new OpsError("not_allowed");
  return job;
}

const subjectOf = (job: { id: string }): string => `job:${job.id}`;
const labelOf = (job: Pick<JobRow, "seq" | "title">): string =>
  `${jobNumber(job.seq)} ${job.title}`;

/** The people who sign work off: every active manager and dispatcher. */
export async function deciders(ctx: Ctx): Promise<string[]> {
  const members = await ctx.store.list("members");
  return members
    .filter((m) => m.active && can(m.role, "requests.decide") && m.id !== ctx.me.id)
    .map((m) => m.id);
}

async function checkRefs(ctx: Ctx, input: { site_id: string; assignee: string }): Promise<void> {
  const [, member] = await Promise.all([
    input.site_id ? ctx.store.get("sites", input.site_id) : null,
    input.assignee ? ctx.store.get("members", input.assignee) : null,
  ]);
  if (member && !member.active) throw new OpsError("invalid", "assignee is switched off");
}

function assigned(ctx: Ctx, job: { id: string; seq: number; title: string; day: string | null }, to: string) {
  if (!to || to === ctx.me.id) return;
  ctx.after(
    tell(
      ctx.gw,
      "job-assigned",
      [to],
      { job: labelOf(job), day: job.day ? spokenDay(job.day) : "a day to be agreed", id: job.id },
      `assigned:${job.id}:${ctx.now.getTime()}`,
    ),
  );
}

const JobFields = z.strictObject({
  title: Line,
  details: Para,
  site_id: z.string().max(64).default(""),
  assignee: z.string().max(64).default(""),
  day: Day.nullable().default(null),
  start: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .or(z.literal(""))
    .default(""),
  hours: z.number().min(0).max(24).default(1),
  priority: z.enum(PRIORITIES).default("normal"),
  needs_sign_off: z.boolean().default(false),
});

const Steps = z.array(Line).max(40).default([]);
const step = (text: string): ChecklistItem => ({
  id: crypto.randomUUID().slice(0, 8),
  text,
  done: false,
  by: null,
});

/** Numbers run per workspace; the unique key settles two jobs created at the same moment. */
async function createNumbered(
  ctx: Ctx,
  data: Record<string, unknown>,
): Promise<{ id: string; seq: number }> {
  const [last] = await ctx.store.list("work_orders", {
    orderBy: { field: "seq", dir: "desc" },
    limit: 1,
  });
  const first = last ? last.seq + 1 : FIRST_NUMBER;
  for (let seq = first; seq < first + 5; seq += 1) {
    try {
      const id = await unique(
        ctx.store.create("work_orders", {
          ...data,
          seq,
          key: scoped(ctx.workspace.id, String(seq)),
        }),
        "taken",
      );
      return { id, seq };
    } catch (err) {
      if (!(err instanceof OpsError && err.reason === "taken")) throw err;
    }
  }
  throw new OpsError("busy", "no free job number after five tries");
}

const DataUrlBody = z
  .string()
  .min(32)
  .max(1_200_000)
  .regex(/^[A-Za-z0-9+/]+=*$/);
const Uploaded = z.object({ id: z.string() });
const Link = z.object({ url: z.string() });

export const jobOperations = {
  "jobs.board": operation({
    input: z.strictObject({ assignee: z.string().max(64).default("") }),
    run: async (ctx, input) => {
      const [jobs, n] = await Promise.all([readable(ctx), names(ctx)]);
      const since = addDays(ctx.today, -14);
      const cards = jobs
        .filter((j) => j.state !== "done" || (j.finished_at ?? j.day ?? "") >= since)
        .filter((j) => input.assignee === "" || j.assignee === input.assignee)
        .map((j) => card(ctx, j, n))
        .sort(byTime);
      return { jobs: cards, people: [...n.people.values()], sites: [...n.sites.values()] };
    },
  }),

  "jobs.between": operation({
    input: z.strictObject({ from: Day, to: Day }),
    run: async (ctx, input) => {
      const [jobs, n] = await Promise.all([readable(ctx, input), names(ctx)]);
      return {
        jobs: jobs.map((j) => card(ctx, j, n)).sort(byTime),
        people: [...n.people.values()],
      };
    },
  }),

  "jobs.get": operation({
    input: z.strictObject({ id: Id }),
    run: async (ctx, input) => {
      const job = await openJob(ctx, input.id);
      const [n, log, site, links] = await Promise.all([
        names(ctx),
        ctx.store.list("activity", {
          where: [{ field: "subject", op: "eq", value: subjectOf(job) }],
          orderBy: { field: "at", dir: "desc" },
          limit: 60,
        }),
        job.site_id ? ctx.store.get("sites", job.site_id) : null,
        Promise.all(
          job.photos.map(async (p) => ({
            ...p,
            url: p.sample
              ? null
              : Link.parse(
                  await ctx.gw.service("POST", `media/attachments/${p.id}/link`, {}),
                ).url,
          })),
        ),
      ]);
      return {
        job: card(ctx, job, n),
        details: job.details,
        checklist: job.checklist,
        photos: links,
        site,
        assignee_id: job.assignee,
        site_id: job.site_id,
        moves: mayWork(ctx, job) ? MOVES[job.state] : [],
        may_edit: can(ctx.me.role, "jobs.plan"),
        activity: log.map((a) => ({
          id: a.id,
          who: n.people.get(a.actor)?.name ?? "Tailboard",
          action: a.action,
          detail: a.detail,
          at: a.at,
        })),
        people: [...n.people.values()],
        sites: [...n.sites.values()],
      };
    },
  }),

  "jobs.options": operation({
    input: None,
    needs: "jobs.plan",
    run: async (ctx) => {
      const n = await names(ctx);
      return { people: [...n.people.values()], sites: [...n.sites.values()] };
    },
  }),

  "jobs.create": operation({
    input: JobFields.extend({ steps: Steps }),
    needs: "jobs.plan",
    run: async (ctx, { steps, ...fields }) => {
      await checkRefs(ctx, fields);
      const { id, seq } = await createNumbered(ctx, {
        ...fields,
        state: "todo",
        checklist: steps.map(step),
        photos: [],
      });
      const job = { id, seq, title: fields.title, day: fields.day };
      await record(ctx, "job.created", subjectOf(job), labelOf(job));
      assigned(ctx, job, fields.assignee);
      return { id, number: jobNumber(seq) };
    },
  }),

  "jobs.update": operation({
    input: JobFields.extend({ id: Id }),
    needs: "jobs.plan",
    run: async (ctx, { id, ...fields }) => {
      const job = await ctx.store.get("work_orders", id);
      await checkRefs(ctx, fields);
      await ctx.gw.update("work_orders", id, fields);
      const changed = [
        ...(job.day !== fields.day || job.start !== fields.start ? ["time"] : []),
        ...(job.assignee !== fields.assignee ? ["technician"] : []),
        ...(job.site_id !== fields.site_id ? ["site"] : []),
        ...(job.title !== fields.title || job.details !== fields.details ? ["details"] : []),
        ...(job.priority !== fields.priority ? ["priority"] : []),
      ];
      await record(ctx, "job.changed", subjectOf(job), labelOf({ ...job, ...fields }), changed.join(", "));
      if (job.assignee !== fields.assignee)
        assigned(ctx, { id, seq: job.seq, title: fields.title, day: fields.day }, fields.assignee);
      return { id };
    },
  }),

  "jobs.schedule": operation({
    input: z.strictObject({ id: Id, day: Day.nullable(), assignee: z.string().max(64).optional() }),
    needs: "jobs.plan",
    run: async (ctx, input) => {
      const job = await ctx.store.get("work_orders", input.id);
      const assignee = input.assignee ?? job.assignee;
      if (assignee) await checkRefs(ctx, { site_id: "", assignee });
      await ctx.gw.update("work_orders", job.id, { day: input.day, assignee });
      await record(ctx, "job.changed", subjectOf(job), labelOf(job), "time");
      if (assignee !== job.assignee) assigned(ctx, { ...job, day: input.day }, assignee);
      return { id: job.id };
    },
  }),

  "jobs.move": operation({
    input: z.strictObject({ id: Id, state: z.enum(JOB_STATES) }),
    run: async (ctx, input) => {
      const job = await workJob(ctx, input.id);
      if (job.state === input.state) return { id: job.id, state: job.state };
      const signs = can(ctx.me.role, "requests.decide");
      // Work that needs a signature goes to be checked unless the person moving it may sign.
      const state: JobState =
        input.state === "done" && job.needs_sign_off && !signs ? "review" : input.state;
      if (!MOVES[job.state].includes(state)) throw new OpsError("wrong_state");
      try {
        await ctx.gw.update("work_orders", job.id, {
          state,
          ...(state === "done" ? { finished_at: ctx.now.toISOString() } : {}),
        });
      } catch (err) {
        if (err instanceof GatewayError && (err.status === 409 || err.status === 422))
          throw new OpsError("wrong_state", err.message);
        throw err;
      }
      await record(ctx, "job.moved", subjectOf(job), labelOf(job), `${job.state}>${state}`);
      if (state === "review") await askSignOff(ctx, job);
      return { id: job.id, state };
    },
  }),

  "jobs.check": operation({
    input: z.strictObject({ id: Id, item: Id, done: z.boolean() }),
    run: async (ctx, input) => {
      const job = await workJob(ctx, input.id);
      const item = job.checklist.find((c) => c.id === input.item);
      if (!item) throw new OpsError("not_found");
      const checklist = job.checklist.map((c) =>
        c.id === input.item ? { ...c, done: input.done, by: input.done ? ctx.me.id : null } : c,
      );
      await ctx.gw.update("work_orders", job.id, { checklist });
      if (input.done) await record(ctx, "job.checked", subjectOf(job), labelOf(job), item.text);
      return { done: checklist.filter((c) => c.done).length, steps: checklist.length };
    },
  }),

  "jobs.add_step": operation({
    input: z.strictObject({ id: Id, text: Line }),
    run: async (ctx, input) => {
      const job = await workJob(ctx, input.id);
      if (job.checklist.length >= 40) throw new OpsError("invalid", "checklist is full");
      const item = step(input.text);
      await ctx.gw.update("work_orders", job.id, { checklist: [...job.checklist, item] });
      return item;
    },
  }),

  "jobs.note": operation({
    input: z.strictObject({ id: Id, text: z.string().trim().min(1).max(1000) }),
    run: async (ctx, input) => {
      const job = await workJob(ctx, input.id);
      await record(ctx, "job.note", subjectOf(job), labelOf(job), input.text);
      return { at: clockOf(ctx.now) };
    },
  }),

  "jobs.photo": operation({
    input: z.strictObject({
      id: Id,
      name: z.string().trim().min(1).max(120),
      type: z.enum(["image/jpeg", "image/png", "image/webp"]),
      data: DataUrlBody,
    }),
    run: async (ctx, input) => {
      const job = await workJob(ctx, input.id);
      const limit = ctx.workspace.kind === "demo" ? 4 : MAX_PHOTOS;
      if (job.photos.filter((p) => !p.sample).length >= limit) throw new OpsError("too_many_photos");
      let uploaded: z.infer<typeof Uploaded>;
      try {
        uploaded = Uploaded.parse(
          await ctx.gw.service("POST", "media/attachments", {
            filename: input.name,
            contentType: input.type,
            visibility: "private",
            tags: [`workspace:${ctx.workspace.id}`],
            alt: `Photo on ${jobNumber(job.seq)}`,
            dataBase64: input.data,
          }),
        );
      } catch (err) {
        if (err instanceof GatewayError && err.status >= 400 && err.status < 500 && err.status !== 429)
          throw new OpsError("bad_photo", err.message);
        throw err;
      }
      const photo: Photo = {
        id: uploaded.id,
        name: input.name,
        by: ctx.me.name,
        at: ctx.now.toISOString(),
      };
      await ctx.gw.update("work_orders", job.id, { photos: [...job.photos, photo] });
      await record(ctx, "job.photo", subjectOf(job), labelOf(job), input.name);
      return { id: photo.id };
    },
  }),
};

async function askSignOff(ctx: Ctx, job: JobRow): Promise<void> {
  const [open] = await ctx.store.list("requests", {
    where: [
      { field: "job", op: "eq", value: job.id },
      { field: "state", op: "eq", value: "pending" },
    ],
    limit: 1,
  });
  if (open) return;
  const summary = `Sign off ${labelOf(job)}`;
  const id = await ctx.store.create("requests", {
    kind: "sign_off",
    summary,
    amount: 0,
    job: job.id,
    requested_by: ctx.me.id,
    state: "pending",
    at: ctx.now.toISOString(),
  });
  await record(ctx, "request.made", `request:${id}`, summary);
  ctx.after(
    deciders(ctx).then((ids) =>
      tell(ctx.gw, "request-made", ids, { who: ctx.me.name, summary }, `request:${id}`),
    ),
  );
}
