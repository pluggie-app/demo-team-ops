import type { JobState, KitState } from "../../core/model";
import { CallError, type AnyAction, type Input } from "./backend";
import type { Visit } from "./visit";
import { KIT } from "./words";

/** What a form post did: a line for the visitor and, for a form on its own page, where to go next. */
export interface Outcome {
  message: string;
  to?: string;
}
type Handler = (visit: Visit, form: FormData) => Promise<Outcome>;

const text = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value.replaceAll("\r\n", "\n") : "";
};
const on = (form: FormData, name: string): boolean => text(form, name) === "on";
const number = (form: FormData, name: string): number => Number(text(form, name) || 0);
/** The backend checks every value against its own schema, so a wrong choice is refused there. */
const choice = <T extends string>(form: FormData, name: string): T => text(form, name) as T;

const post =
  <A extends AnyAction>(action: A, read: (form: FormData) => Input<A>, done: (form: FormData) => Outcome): Handler =>
  async (visit, form) => {
    await visit.call(action, read(form));
    return done(form);
  };

const said =
  (message: string, to?: string) =>
  (): Outcome => ({ message, ...(to ? { to } : {}) });

const jobFields = (f: FormData) => ({
  title: text(f, "title"),
  details: text(f, "details"),
  site_id: text(f, "site_id"),
  assignee: text(f, "assignee"),
  day: text(f, "day") || null,
  start: text(f, "start"),
  hours: number(f, "hours"),
  priority: choice<"low" | "normal" | "high" | "urgent">(f, "priority"),
  needs_sign_off: on(f, "needs_sign_off"),
});

const MOVED: Record<JobState, string> = {
  todo: "Put back in the to-do pile.",
  in_progress: "Marked as on site.",
  blocked: "Marked as held up.",
  review: "Sent to the office for sign-off.",
  done: "Job done.",
};

const MAX_PHOTO = 900_000;

function base64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

export const ACTIONS: Readonly<Record<string, Handler>> = {
  "jobs.create": async (visit, form) => {
    const steps = form.getAll("step").filter((s): s is string => typeof s === "string" && s.trim() !== "");
    const made = await visit.call("jobs.create", { ...jobFields(form), steps });
    return { message: `${made.number} raised.`, to: `/app/jobs/${made.id}` };
  },
  "jobs.update": post(
    "jobs.update",
    (f) => ({ id: text(f, "id"), ...jobFields(f) }),
    (f) => ({ message: "Job sheet updated.", to: `/app/jobs/${encodeURIComponent(text(f, "id"))}` }),
  ),
  "jobs.schedule": post(
    "jobs.schedule",
    (f) => ({ id: text(f, "id"), day: text(f, "day") || null }),
    (f) => ({ message: text(f, "day") ? "Moved to its new day." : "Taken off the calendar." }),
  ),
  "jobs.move": async (visit, form) => {
    const out = await visit.call("jobs.move", { id: text(form, "id"), state: choice<JobState>(form, "state") });
    return { message: MOVED[out.state] };
  },
  "jobs.check": post(
    "jobs.check",
    (f) => ({ id: text(f, "id"), item: text(f, "item"), done: on(f, "done") }),
    said(""),
  ),
  "jobs.add_step": post("jobs.add_step", (f) => ({ id: text(f, "id"), text: text(f, "text") }), said("Step added.")),
  "jobs.note": post("jobs.note", (f) => ({ id: text(f, "id"), text: text(f, "text") }), said("Note added.")),
  "jobs.photo": async (visit, form) => {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new CallError("bad_photo", ["file"]);
    const type = (["image/jpeg", "image/png", "image/webp"] as const).find((t) => t === file.type);
    if (!type || file.size > MAX_PHOTO) throw new CallError("bad_photo", ["file"]);
    await visit.call("jobs.photo", {
      id: text(form, "id"),
      name: (text(form, "name") || file.name.replace(/\.\w+$/, "") || "Photo").slice(0, 120),
      type,
      data: base64(new Uint8Array(await file.arrayBuffer())),
    });
    return { message: "Photo added." };
  },
  "sites.save": post(
    "sites.save",
    (f) => ({
      id: text(f, "id"),
      client: text(f, "client"),
      name: text(f, "name"),
      address: text(f, "address"),
      contact: text(f, "contact"),
      phone: text(f, "phone"),
      access_notes: text(f, "access_notes"),
    }),
    said("Customer saved.", "/app/customers"),
  ),
  "shifts.book": post(
    "shifts.book",
    (f) => ({
      member: text(f, "member"),
      day: text(f, "day"),
      slot: choice<"early" | "midday" | "late">(f, "slot"),
      note: "",
    }),
    said("Shift booked."),
  ),
  "shifts.cancel": post("shifts.cancel", (f) => ({ id: text(f, "id") }), said("Shift taken off.")),
  "stock.add": post(
    "stock.add",
    (f) => ({
      sku: text(f, "sku"),
      name: text(f, "name"),
      quantity: number(f, "quantity"),
      reorder_level: number(f, "reorder_level"),
      location: text(f, "location"),
    }),
    said("Part added.", "/app/stock"),
  ),
  "stock.adjust": post("stock.adjust", (f) => ({ id: text(f, "id"), by: number(f, "by") }), said("")),
  "kit.add": post(
    "kit.add",
    (f) => ({ tag: text(f, "tag"), name: text(f, "name"), service_due: text(f, "service_due") || null }),
    said("Equipment added.", "/app/stock"),
  ),
  "kit.move": post(
    "kit.move",
    (f) => ({ id: text(f, "id"), state: choice<KitState>(f, "state") }),
    (f) => ({ message: `Now: ${KIT[choice<KitState>(f, "state")].toLowerCase()}.` }),
  ),
  "requests.make": post(
    "requests.make",
    (f) => {
      const kind = choice<"purchase" | "time_off">(f, "kind");
      return { kind, summary: text(f, "summary"), amount: kind === "purchase" ? number(f, "amount") : 0 };
    },
    said("Sent to the office.", "/app/approvals"),
  ),
  "requests.decide": post(
    "requests.decide",
    (f) => ({ id: text(f, "id"), approve: on(f, "approve"), note: text(f, "note") }),
    (f) => ({ message: on(f, "approve") ? "Approved. They have been told." : "Turned down. They have been told." }),
  ),
  "inbox.read": post(
    "inbox.read",
    (f) => (text(f, "id") ? { ids: [text(f, "id")] } : {}),
    (f) => ({ message: text(f, "id") ? "" : "All read." }),
  ),
  "team.change": post(
    "team.change",
    (f) => ({
      id: text(f, "id"),
      role: choice<"manager" | "dispatcher" | "technician">(f, "role"),
      active: on(f, "active"),
    }),
    said("Team updated."),
  ),
  "invites.revoke": post("invites.revoke", (f) => ({ id: text(f, "id") }), said("Invite cancelled.")),
  "account.update": post(
    "account.update",
    (f) => ({ name: text(f, "name"), phone: text(f, "phone"), skills: text(f, "skills") }),
    said("Saved."),
  ),
  "workspace.rename": post("workspace.rename", (f) => ({ name: text(f, "name") }), said("Company renamed.")),
};
