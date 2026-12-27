import { beforeEach, describe, expect, it } from "vitest";
import { answer, operations, type Action, type Runtime } from "../core/api";
import { Gateway } from "../core/gateway";
import type { SessionInput } from "../core/session";
import { MAX_DEMOS } from "../core/sample";
import { removeExpired } from "../core/tidy";
import { FAKE_PROJECT, FakePluggie } from "./fake/pluggie";

const URL_ = "https://pluggie.test";
let fake: FakePluggie;
let pending: Promise<unknown>[];

const runtime = (now = new Date()): Runtime => ({
  gw: new Gateway(URL_, "function-token", fake.fetch),
  apiUrl: URL_,
  project: FAKE_PROJECT,
  now,
  fetchFn: fake.fetch,
  after: (w) => pending.push(w),
});

async function call(session: SessionInput, action: string, input: unknown = {}, now?: Date) {
  const out = await answer(runtime(now), { session, action, input });
  await Promise.all(pending.splice(0));
  return out;
}
async function good<T = Record<string, never>>(
  session: SessionInput,
  action: string,
  input: unknown = {},
): Promise<T> {
  const out = await call(session, action, input);
  if (!out.body.ok) throw new Error(`${action}: ${out.body.reason} ${out.body.fields?.join()}`);
  return out.body.result as T;
}
const reason = async (session: SessionInput, action: string, input: unknown = {}) => {
  const out = await call(session, action, input);
  return out.body.ok ? "ok" : out.body.reason;
};

const NONE: SessionInput = { kind: "none" };
async function demo() {
  const d = await good<{ workspace: string; key: string }>(NONE, "demo.start");
  const as = (role: "manager" | "technician"): SessionInput => ({ kind: "guest", ...pick(d), as: role });
  return { ...d, manager: as("manager"), technician: as("technician") };
}
const pick = (d: { workspace: string; key: string }) => ({ workspace: d.workspace, key: d.key });
function user(email: string): SessionInput {
  return { kind: "user", accessToken: fake.issue(fake.register(email, "long enough", email)) };
}
async function owner(email: string): Promise<SessionInput> {
  const session = user(email);
  await good(session, "workspace.open", { company: `${email} Ltd`, trade: "heating", name: email });
  return session;
}

interface Card {
  id: string;
  title: string;
  state: string;
  assignee: { id: string; name: string } | null;
}
const board = (s: SessionInput) =>
  good<{ jobs: Card[]; people: { id: string; name: string }[] }>(s, "jobs.board");
const jobNamed = async (s: SessionInput, title: string): Promise<Card> => {
  const job = (await board(s)).jobs.find((j) => j.title.includes(title));
  if (!job) throw new Error(`no job ${title}`);
  return job;
};

/** Every row a company owns. Tables without any are left out: a lookup creates them empty. */
const rowsOf = (workspace: string): string =>
  JSON.stringify(
    [...fake.rows]
      .map(([name, t]) => [name, [...t.values()].filter((r) => r.workspace === workspace)] as const)
      .filter(([, rows]) => rows.length > 0),
  );

beforeEach(() => {
  fake = new FakePluggie(URL_);
  pending = [];
});

describe("a new sign-up", () => {
  it("sees an empty company, whatever they read", async () => {
    await demo();
    const session = await owner("new@example.com");
    const week = { from: "2020-01-01", to: "2040-01-01" };
    const reads: [Action, unknown][] = [
      ["jobs.board", {}],
      ["jobs.between", week],
      ["sites.list", {}],
      ["stock.list", {}],
      ["requests.list", {}],
      ["inbox.list", {}],
      ["shifts.week", {}],
    ];
    const seen = JSON.stringify(
      await Promise.all(reads.map(([action, input]) => good(session, action, input))),
    );
    expect(seen).not.toMatch(/Priya|Crumb Street|Boiler|Contactor/);
    const audit = await good<{ rows: { action: string }[] }>(session, "audit.list");
    expect(audit.rows.map((r) => r.action)).toEqual(["workspace.created"]);
    const team = await good<{ members: { name: string }[] }>(session, "team.list");
    expect(team.members).toHaveLength(1);
  });

  it("cannot reach another company's rows by id, in any action that takes one", async () => {
    const d = await demo();
    const session = await owner("nosy@example.com");
    const before = rowsOf(d.workspace);
    const first = (table: string): string => {
      const row = [...fake.table(table).values()].find((r) => r.workspace === d.workspace);
      if (!row) throw new Error(`no ${table}`);
      return row.id;
    };
    const job = first("work_orders");
    const site = first("sites");
    const fields = { title: "x", day: null };
    const attempts: [Action, unknown][] = [
      ["jobs.get", { id: job }],
      ["jobs.update", { id: job, ...fields }],
      ["jobs.create", { ...fields, site_id: site }],
      ["jobs.create", { ...fields, assignee: first("members") }],
      ["jobs.schedule", { id: job, day: null }],
      ["jobs.move", { id: job, state: "in_progress" }],
      ["jobs.check", { id: job, item: "s0-0", done: true }],
      ["jobs.add_step", { id: job, text: "x" }],
      ["jobs.note", { id: job, text: "x" }],
      ["jobs.photo", { id: job, name: "x.png", type: "image/png", data: "A".repeat(64) }],
      ["sites.save", { id: site, client: "x", name: "x" }],
      ["shifts.book", { member: first("members"), day: "2026-12-28", slot: "late" }],
      ["shifts.cancel", { id: first("shifts") }],
      ["stock.adjust", { id: first("stock_items"), by: 1 }],
      ["kit.move", { id: first("equipment_items"), state: "in_repair" }],
      ["requests.decide", { id: first("requests"), approve: true }],
      ["team.change", { id: first("members"), role: "technician", active: false }],
      ["invites.revoke", { id: first("members") }],
    ];
    for (const [action, input] of attempts)
      expect([action, await reason(session, action, input)]).toEqual([action, "not_found"]);
    // Every action that takes a row id is on the list above.
    const byId = Object.entries(operations)
      .filter(([, op]) => "id" in op.input.shape || "member" in op.input.shape)
      .map(([name]) => name);
    expect(new Set(attempts.map(([a]) => a))).toEqual(new Set([...byId, "jobs.create"]));
    expect(rowsOf(d.workspace)).toBe(before);
  });

  it("has no company until one is opened, and only ever one", async () => {
    const session = user("a@example.com");
    expect(await reason(session, "today")).toBe("no_workspace");
    await good(session, "workspace.open", { company: "A", trade: "other", name: "A" });
    expect(await reason(session, "workspace.open", { company: "B", trade: "other", name: "A" })).toBe("already_member");
  });
});

describe("who is calling", () => {
  it("refuses no session, a forged token, an expired one and one signed by another key", async () => {
    const account = fake.register("b@example.com", "long enough", "B");
    const token = fake.issue(account);
    const [head, body] = token.split(".");
    const stranger = new FakePluggie(URL_).issue(account);
    for (const accessToken of ["nonsense", `${head}.${body}.AAAA`, fake.issue(account, -5), stranger])
      expect(await reason({ kind: "user", accessToken }, "today")).toBe("signed_out");
    expect(await reason(NONE, "today")).toBe("signed_out");
  });

  it("opens a sample company only with its own key, and only for a day", async () => {
    const [a, b] = [await demo(), await demo()];
    const crossed: SessionInput = { kind: "guest", workspace: a.workspace, key: b.key, as: "manager" };
    expect(await reason(crossed, "today")).toBe("demo_over");
    const later = await call(a.manager, "today", {}, new Date(Date.now() + 25 * 3_600_000));
    expect(later.status).toBe(401);
    const live = await owner("live@example.com");
    const row = [...fake.table("workspaces").values()].find((w) => w.kind === "live");
    expect(live.kind).toBe("user");
    expect(await reason({ ...crossed, workspace: String(row?.id) }, "today")).toBe("demo_over");
  });

  it("shuts out a member who was switched off", async () => {
    const boss = await owner("boss@example.com");
    const { code } = await good<{ code: string }>(boss, "invites.create", { role: "technician" });
    const worker = user("worker@example.com");
    await good(worker, "invites.accept", { code, name: "Worker" });
    const { members } = await good<{ members: { id: string; name: string }[] }>(boss, "team.list");
    const id = members.find((m) => m.name === "Worker")?.id;
    await good(boss, "team.change", { id, role: "technician", active: false });
    expect(await reason(worker, "today")).toBe("not_allowed");
  });
});

describe("roles", () => {
  it("gives a technician only their own jobs", async () => {
    const d = await demo();
    const mine = await board(d.technician);
    expect(mine.jobs.length).toBeGreaterThan(2);
    expect(new Set(mine.jobs.map((j) => j.assignee?.name))).toEqual(new Set(["Ada Whitlock"]));
    const other = await jobNamed(d.manager, "Fire alarm");
    expect(await reason(d.technician, "jobs.get", { id: other.id })).toBe("not_found");
    expect(await reason(d.technician, "jobs.move", { id: other.id, state: "done" })).toBe("not_found");
  });

  it("refuses a technician every planning and management action", async () => {
    const d = await demo();
    for (const [name, op] of Object.entries(operations)) {
      if (!("needs" in op) || !op.needs) continue;
      expect([name, await reason(d.technician, name)]).toEqual([name, "not_allowed"]);
    }
  });

  it("lets a dispatcher spend up to the limit and keeps team and audit for the manager", async () => {
    const boss = await owner("boss@example.com");
    const joinAs = async (role: string, email: string) => {
      const { code } = await good<{ code: string }>(boss, "invites.create", { role });
      const session = user(email);
      await good(session, "invites.accept", { code, name: email });
      return session;
    };
    const desk = await joinAs("dispatcher", "desk@example.com");
    const tech = await joinAs("technician", "tech@example.com");
    const ask = async (s: SessionInput, amount: number) =>
      (await good<{ id: string }>(s, "requests.make", { kind: "purchase", summary: "Parts", amount })).id;
    expect(await reason(desk, "requests.decide", { id: await ask(tech, 250), approve: true })).toBe("ok");
    expect(await reason(desk, "requests.decide", { id: await ask(tech, 251), approve: true })).toBe("not_allowed");
    expect(await reason(desk, "requests.decide", { id: await ask(desk, 10), approve: true })).toBe("not_allowed");
    expect(await reason(desk, "audit.list")).toBe("not_allowed");
    expect(await reason(desk, "invites.create", { role: "manager" })).toBe("not_allowed");
  });

  it("never leaves a company without a manager", async () => {
    const boss = await owner("boss@example.com");
    const { members } = await good<{ members: { id: string }[] }>(boss, "team.list");
    expect(await reason(boss, "team.change", { id: members[0]?.id, role: "technician", active: true })).toBe("last_manager");
  });
});

describe("invites", () => {
  it("work once, name the company, and are refused in the demo", async () => {
    const boss = await owner("boss@example.com");
    const { code } = await good<{ code: string }>(boss, "invites.create", { role: "dispatcher" });
    expect(await good(NONE, "invites.peek", { code })).toEqual({ company: "boss@example.com Ltd", role: "dispatcher" });
    await good(user("one@example.com"), "invites.accept", { code, name: "One" });
    expect(await reason(user("two@example.com"), "invites.accept", { code, name: "Two" })).toBe("invite_used");
    expect(JSON.stringify([...fake.table("invites").values()])).not.toContain(code);
    expect(await reason((await demo()).manager, "invites.create", { role: "manager" })).toBe("demo_only");
  });
});

describe("the working day", () => {
  it("sends finished work to be signed off, and the approval closes the job", async () => {
    const d = await demo();
    const job = await jobNamed(d.technician, "Boiler losing pressure");
    expect(await good(d.technician, "jobs.move", { id: job.id, state: "done" })).toMatchObject({ state: "review" });
    const { requests } = await good<{ requests: { id: string; summary: string; job: string }[] }>(d.manager, "requests.list");
    const asked = requests.find((r) => r.job === job.id);
    expect(asked?.summary).toContain("Boiler losing pressure");
    await good(d.manager, "requests.decide", { id: asked?.id, approve: true });
    expect((await jobNamed(d.manager, "Boiler losing pressure")).state).toBe("done");
    const box = await good<{ items: { title: string }[] }>(d.technician, "inbox.list");
    expect(box.items[0]?.title).toBe("Your request was approved");
    expect(await reason(d.manager, "requests.decide", { id: asked?.id, approve: false })).toBe("already_decided");
  });

  it("numbers jobs in order and refuses a move the workflow does not have", async () => {
    const boss = await owner("boss@example.com");
    const a = await good<{ id: string; number: string }>(boss, "jobs.create", { title: "First", steps: ["Look"] });
    const b = await good<{ number: string }>(boss, "jobs.create", { title: "Second" });
    expect([a.number, b.number]).toEqual(["TB-1001", "TB-1002"]);
    expect(await reason(boss, "jobs.move", { id: a.id, state: "done" })).toBe("wrong_state");
  });

  it("ticks steps, keeps notes and stores a photo as a private file", async () => {
    const d = await demo();
    const { id } = await jobNamed(d.technician, "Annual boiler service");
    const get = () => good<{ checklist: { id: string; done: boolean }[]; photos: { url: string }[]; activity: { action: string; detail: string }[] }>(d.technician, "jobs.get", { id });
    const item = (await get()).checklist[0]?.id;
    expect(await good(d.technician, "jobs.check", { id, item, done: true })).toEqual({ done: 1, steps: 4 });
    await good(d.technician, "jobs.note", { id, text: "Flue is clear." });
    await good(d.technician, "jobs.photo", { id, name: "flue.png", type: "image/png", data: "A".repeat(64) });
    const job = await get();
    expect(job.photos[0]?.url).toMatch(/^data:image\/png/);
    expect(job.activity.map((a) => a.action).sort()).toEqual(["job.checked", "job.note", "job.photo"]);
  });

  it("refuses a double-booked shift, a repeated part number and stock below nothing", async () => {
    const d = await demo();
    const week = await good<{ people: { id: string }[] }>(d.manager, "shifts.week");
    const shift = { member: week.people[0]?.id, day: "2031-01-06", slot: "late" };
    await good(d.manager, "shifts.book", shift);
    expect(await reason(d.manager, "shifts.book", shift)).toBe("slot_taken");
    const part = { sku: "ptfe-12", name: "Tape", quantity: 1, reorder_level: 1 };
    expect(await reason(d.manager, "stock.add", part)).toBe("taken");
    const { stock } = await good<{ stock: { id: string; quantity: number }[] }>(d.manager, "stock.list");
    expect(await reason(d.technician, "stock.adjust", { id: stock[0]?.id, by: -500 })).toBe("not_enough_stock");
  });

  it("answers a platform fault with a reason and none of its words", async () => {
    const d = await demo();
    fake.down = true;
    expect(await call(d.manager, "today")).toEqual({ status: 503, body: { ok: false, reason: "backend" } });
  });
});

describe("tidying", () => {
  it("replaces the oldest sample company when the shelf is full, but never a fresh one", async () => {
    const at = (minutes: number) => new Date(Date.now() + minutes * 60_000);
    for (let i = 0; i < MAX_DEMOS; i++) expect((await call(NONE, "demo.start", {}, at(i))).status).toBe(200);
    const oldest = [...fake.table("workspaces").keys()][0] ?? "";
    expect((await call(NONE, "demo.start", {}, at(20))).body).toEqual({ ok: false, reason: "busy" });
    expect((await call(NONE, "demo.start", {}, at(31))).status).toBe(200);
    expect(fake.table("workspaces").size).toBe(MAX_DEMOS);
    expect(fake.table("workspaces").has(oldest)).toBe(false);
    // The free plan stops at 1,000 entries; the rest of the room is for real companies.
    expect(fake.entryCount()).toBeLessThan(750);
  });

  it("says that the project is full instead of blaming the connection", async () => {
    fake.entryCap = 40;
    expect(await reason(NONE, "demo.start")).toBe("full");
  });

  it("removes expired sample companies whole and leaves real ones alone", async () => {
    const boss = await owner("boss@example.com");
    await good(boss, "jobs.create", { title: "Keep me" });
    await demo();
    const soon = new Gateway(URL_, "t", fake.fetch);
    expect(await removeExpired(soon, new Date(), 10)).toBe(0);
    expect(await removeExpired(soon, new Date(Date.now() + 25 * 3_600_000), 10)).toBe(1);
    expect(fake.table("workspaces").size).toBe(1);
    expect(fake.table("sites").size).toBe(0);
    expect((await board(boss)).jobs.map((j) => j.title)).toEqual(["Keep me"]);
  });
});
