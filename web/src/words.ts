import type { Reason } from "../../core/errors";
import type { ActivityKind, JobState, KitState, Priority, RequestKind, Slot, Trade } from "../../core/model";
import type { Role } from "../../core/roles";
import { addDays, dayOf, TIME_ZONE } from "../../core/time";
import type { AuthProblem } from "./backend";

export const PRODUCT = "Tailboard";

/** Every sentence a refusal is shown as. The backend only ever sends the reason. */
export const REFUSALS: Record<Reason, string> = {
  signed_out: "You are signed out. Sign in again to carry on.",
  demo_over: "This sample company has expired. Start a new one; it takes a few seconds.",
  no_workspace: "Set up your company first.",
  not_allowed: "Your role cannot do that. Ask a manager.",
  not_found: "We could not find that. It may have been removed.",
  invalid: "Something in the form needs another look.",
  already_member: "This account already belongs to a company.",
  invite_used: "This invite has been used or has run out. Ask your manager for a new one.",
  taken: "That code is already in use. Pick another.",
  wrong_state: "This job has moved on since you opened it. Here is where it stands now.",
  already_decided: "Somebody has already decided this one.",
  slot_taken: "They are already booked for that slot.",
  not_enough_stock: "There are not that many left on the shelf.",
  last_manager: "A company needs at least one manager. Make somebody else a manager first.",
  demo_only: "Invites are switched off in the sample company. Create your own to invite people.",
  too_many_photos: "This job has all the photos it can hold.",
  bad_photo: "That picture could not be read. Try a JPEG or PNG.",
  busy: "A lot of people are here right now. Give it a minute and try again.",
  full: "This demonstration has run out of room, so nothing new can be saved. Try again later.",
  backend: "We could not reach the office. Nothing was lost; try again in a moment.",
};

export const AUTH_PROBLEMS: Record<AuthProblem, string> = {
  off: "Accounts are not open yet. The sample company works without one.",
  wrong: "That email and password do not match an account.",
  email_taken: "There is already an account with that email. Sign in instead.",
  weak_password: "Pick a longer password: at least 10 characters, and not a common one.",
  invalid: "Check the email address and the password, then try again.",
  slow_down: "Too many tries. Wait a few minutes, then try again.",
  extra_step: "This account needs a second sign-in step, which Tailboard cannot do yet.",
  check_mail: "This account still needs its email address confirmed.",
  backend: "We could not reach the sign-in service. Try again in a moment.",
};

export const ROLE: Record<Role, string> = {
  manager: "Manager",
  dispatcher: "Dispatcher",
  technician: "Technician",
};
export const ROLE_ABOUT: Record<Role, string> = {
  manager: "Sees and changes everything, including the team and the audit trail.",
  dispatcher: "Plans jobs and shifts, runs the stores and signs off spending up to £250.",
  technician: "Sees their own jobs and shifts, takes stock and asks for what they need.",
};
export const STATE: Record<JobState, string> = {
  todo: "To do",
  in_progress: "On site",
  blocked: "Held up",
  review: "To sign off",
  done: "Done",
};
/** What the button that makes the move says. */
export const MOVE: Record<JobState, string> = {
  todo: "Put back",
  in_progress: "Start work",
  blocked: "Hold up",
  review: "Send for sign-off",
  done: "Finish job",
};
export const PRIORITY: Record<Priority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};
export const KIT: Record<KitState, string> = {
  available: "In the stores",
  checked_out: "Out",
  in_repair: "In repair",
};
export const REQUEST: Record<RequestKind, string> = {
  sign_off: "Sign-off",
  purchase: "Purchase",
  time_off: "Time off",
};
export const SLOT: Record<Slot, string> = { early: "Early", midday: "Midday", late: "Late" };
export const TRADE: Record<Trade, string> = {
  heating: "Heating and gas",
  electrical: "Electrical",
  plumbing: "Plumbing and drainage",
  facilities: "Facilities and maintenance",
  fire_security: "Fire and security",
  other: "Something else",
};

const move = (detail: string): string => {
  const [from, to] = detail.split(">") as [string, string];
  const names: Record<string, string> = { ...STATE, ...KIT, ...ROLE };
  return `${names[from] ?? from} → ${names[to] ?? to}`;
};

/** One line of the activity log or the audit trail, after the person's name. */
export function deed(action: string, detail: string): { said: string; quote: string } {
  const plain = (said: string, quote = detail) => ({ said, quote });
  switch (action as ActivityKind) {
    case "workspace.created":
      return plain("opened the company");
    case "member.joined":
      return plain("joined the team");
    case "member.changed":
      return plain("changed a team member", detail.replace(/\w+>\w+/, move));
    case "invite.created":
      return plain("made an invite link");
    case "site.created":
      return plain("added a customer site");
    case "site.changed":
      return plain("changed a customer site");
    case "job.created":
      return plain("raised the job");
    case "job.changed":
      return plain(detail ? `changed the ${detail}` : "changed the job", "");
    case "job.moved":
      return plain("moved the job", move(detail));
    case "job.checked":
      return plain("ticked off");
    case "job.note":
      return plain("wrote");
    case "job.photo":
      return plain("added a photo");
    case "shift.booked":
      return plain("booked a shift");
    case "shift.cancelled":
      return plain("took a shift off");
    case "stock.added":
      return plain("added a part");
    case "stock.adjusted":
      return plain("changed the count");
    case "kit.added":
      return plain("added equipment");
    case "kit.moved":
      return plain("moved equipment", move(detail));
    case "request.made":
      return plain("asked for approval");
    case "request.approved":
      return plain("approved");
    case "request.rejected":
      return plain("turned down");
    default:
      return plain(action.replace(/[._]/g, " "));
  }
}

const format = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-GB", options);
  return (day: string): string => f.format(new Date(`${day}T12:00:00Z`));
};
export const longDay = format({ weekday: "long", day: "numeric", month: "long" });
export const shortDay = format({ weekday: "short", day: "numeric", month: "short" });
export const weekday = format({ weekday: "short" });
export const dayOfMonth = format({ day: "numeric" });
export const dayMonth = format({ day: "numeric", month: "short" });

export function nearDay(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  if (day === addDays(today, -1)) return "Yesterday";
  return shortDay(day);
}

const CLOCK = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});
export function stamp(at: string | null, now = new Date()): string {
  if (!at) return "";
  const when = new Date(at);
  return `${nearDay(dayOf(when), dayOf(now))} ${CLOCK.format(when)}`;
}

export const pounds = (amount: number): string =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
export const hours = (n: number): string => `${n} ${n === 1 ? "hour" : "hours"}`;
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? "")
    .join("")
    .toUpperCase();
export const firstName = (name: string): string => name.split(/\s+/)[0] ?? name;
