import { z } from "zod";
import { ROLES } from "./roles";

const text = z
  .string()
  .nullish()
  .transform((v) => v ?? "");
const count = z
  .number()
  .nullish()
  .transform((v) => v ?? 0);
const flag = z
  .boolean()
  .nullish()
  .transform((v) => v ?? false);
/** A date field comes back as an instant; a day is its first ten characters. */
const day = z
  .string()
  .nullish()
  .transform((v) => (v ? v.slice(0, 10) : null));
const instant = z
  .string()
  .nullish()
  .transform((v) => v ?? null);

export const JOB_STATES = ["todo", "in_progress", "blocked", "review", "done"] as const;
export type JobState = (typeof JOB_STATES)[number];
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const REQUEST_KINDS = ["sign_off", "purchase", "time_off"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_STATES = ["pending", "approved", "rejected"] as const;
export const KIT_STATES = ["available", "checked_out", "in_repair"] as const;
export type KitState = (typeof KIT_STATES)[number];
export const SLOTS = ["early", "midday", "late"] as const;
export type Slot = (typeof SLOTS)[number];
export const SLOT_HOURS: Record<Slot, string> = {
  early: "07:00–11:00",
  midday: "11:00–15:00",
  late: "15:00–19:00",
};
export const TRADES = [
  "heating",
  "electrical",
  "plumbing",
  "facilities",
  "fire_security",
  "other",
] as const;
export type Trade = (typeof TRADES)[number];

/** The moves a job may make. The `work_orders` workflow in pluggie.yaml enforces the same table. */
export const MOVES: Record<JobState, readonly JobState[]> = {
  todo: ["in_progress"],
  in_progress: ["blocked", "review", "done"],
  blocked: ["in_progress"],
  review: ["in_progress", "done"],
  done: [],
};

export const ChecklistItem = z.object({
  id: z.string(),
  text: z.string(),
  done: z.boolean(),
  by: z.string().nullable(),
});
export type ChecklistItem = z.infer<typeof ChecklistItem>;

/** A photo is a private Media file, or one of the app's own sample pictures. */
export const Photo = z.object({
  id: z.string(),
  name: z.string(),
  by: z.string(),
  at: z.string(),
  sample: z.string().optional(),
});
export type Photo = z.infer<typeof Photo>;

const list = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .nullish()
    .transform((v) => v ?? []);

const base = { id: z.string(), workspace: z.string() };

/** Every collection as the app reads it, by name. `workspaces` itself has no owner column. */
export const TABLES = {
  members: z.object({
    ...base,
    user_id: text,
    name: z.string(),
    email: text,
    phone: text,
    role: z.enum(ROLES),
    skills: text,
    active: flag,
  }),
  invites: z.object({
    ...base,
    code_hash: z.string(),
    role: z.enum(ROLES),
    invited_by: text,
    expires_at: instant,
    accepted_by: text,
  }),
  sites: z.object({
    ...base,
    client: z.string(),
    name: z.string(),
    address: text,
    contact: text,
    phone: text,
    access_notes: text,
  }),
  work_orders: z.object({
    ...base,
    seq: count,
    title: z.string(),
    details: text,
    site_id: text,
    assignee: text,
    day,
    start: text,
    hours: count,
    priority: z.enum(PRIORITIES),
    state: z.enum(JOB_STATES),
    needs_sign_off: flag,
    checklist: list(ChecklistItem),
    photos: list(Photo),
    finished_at: instant,
    late_alert_on: day,
  }),
  shifts: z.object({ ...base, member: z.string(), day, slot: z.enum(SLOTS), note: text }),
  stock_items: z.object({
    ...base,
    sku: z.string(),
    name: z.string(),
    quantity: count,
    reorder_level: count,
    location: text,
  }),
  equipment_items: z.object({
    ...base,
    tag: z.string(),
    name: z.string(),
    state: z.enum(KIT_STATES),
    holder: text,
    service_due: day,
  }),
  requests: z.object({
    ...base,
    kind: z.enum(REQUEST_KINDS),
    summary: z.string(),
    amount: count,
    job: text,
    requested_by: z.string(),
    state: z.enum(REQUEST_STATES),
    decided_by: text,
    note: text,
    at: instant,
  }),
  activity: z.object({
    ...base,
    actor: text,
    action: z.string(),
    subject: text,
    label: text,
    detail: text,
    at: instant,
  }),
} as const;

export type Table = keyof typeof TABLES;
export type RowOf<T extends Table> = z.infer<(typeof TABLES)[T]>;

export const WorkspaceRow = z.object({
  id: z.string(),
  name: z.string(),
  trade: z.enum(TRADES).nullish(),
  kind: z.enum(["live", "demo"]),
  guest_hash: text,
  expires_at: instant,
});
export type WorkspaceRow = z.infer<typeof WorkspaceRow>;

export const ACTIVITY = [
  "workspace.created",
  "member.joined",
  "member.changed",
  "invite.created",
  "site.created",
  "site.changed",
  "job.created",
  "job.changed",
  "job.moved",
  "job.checked",
  "job.note",
  "job.photo",
  "shift.booked",
  "shift.cancelled",
  "stock.added",
  "stock.adjusted",
  "kit.added",
  "kit.moved",
  "request.made",
  "request.approved",
  "request.rejected",
] as const;
export type ActivityKind = (typeof ACTIVITY)[number];
