import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handle } from "../web/src/app";
import { SITE_PAGES } from "../web/src/pages/site";
import { backend } from "./fake/backend";
import { FakePluggie } from "./fake/pluggie";

const SITE = "https://tailboard.test";
let fake: FakePluggie;
let allowed: boolean;
let accounts: "open" | "closed";

beforeEach(() => {
  fake = new FakePluggie("https://pluggie.test");
  allowed = true;
  accounts = "open";
  vi.stubGlobal("fetch", backend(fake, (work) => void work));
});
afterEach(() => vi.unstubAllGlobals());

/** One browser: it keeps its cookies and does not follow redirects by itself. */
class Browser {
  readonly jar = new Map<string, string>();
  readonly set: string[] = [];

  async send(path: string, form?: Record<string, string>, headers: Record<string, string> = {}): Promise<Response> {
    const limit = { limit: async () => ({ success: allowed }) };
    const response = await handle(
      new Request(SITE + path, {
        method: form ? "POST" : "GET",
        headers: { cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "), origin: SITE, ...headers },
        ...(form ? { body: new URLSearchParams(form) } : {}),
      }),
      { PLUGGIE_API_URL: fake.url, PLUGGIE_TOKEN: "worker-token", ACCOUNTS: accounts, DEMO_LIMIT: limit, AUTH_LIMIT: limit, WRITE_LIMIT: limit },
    );
    for (const cookie of response.headers.getSetCookie()) {
      this.set.push(cookie);
      const [name = "", value = ""] = (cookie.split(";")[0] ?? "").split("=");
      if (cookie.includes("Max-Age=0")) this.jar.delete(name);
      else this.jar.set(name, value);
    }
    return response;
  }
  async text(path: string): Promise<string> {
    return (await this.send(path)).text();
  }
}

const json = { accept: "application/json" };
const person = (email: string) => ({ email, password: "long enough 1", name: "New Person" });

async function owner(email: string): Promise<Browser> {
  const b = new Browser();
  expect((await b.send("/sign-up", person(email))).status).toBe(303);
  const opened = await b.send("/welcome", { company: `Firm of ${email.split("@")[0]}`, trade: "heating", name: "New Person" });
  expect(opened.headers.get("location")).toBe("/app");
  return b;
}

describe("a new sign-up, through the site", () => {
  it("is asked for a company first, then sees an empty one and nothing of anybody else's", async () => {
    const other = new Browser();
    await other.send("/demo", { as: "manager" });
    const theirs = await other.text("/app/jobs");
    expect(theirs).toContain("Boiler losing pressure");
    const id = /\/app\/jobs\/([\w-]{8,})"/.exec(theirs)?.[1];
    expect(id).toBeTruthy();

    const fresh = new Browser();
    await fresh.send("/sign-up", person("fresh@example.test"));
    expect((await fresh.send("/app")).headers.get("location")).toBe("/welcome");
    await fresh.send("/welcome", { company: "Fresh Ltd", trade: "heating", name: "Fresh" });
    for (const path of ["/app", "/app/jobs", "/app/calendar", "/app/customers", "/app/stock", "/app/approvals", "/app/inbox", "/app/audit"]) {
      const response = await fresh.send(path);
      const body = await response.text();
      expect(response.status, path).toBe(200);
      for (const word of ["Boiler losing", "Quayside", "Ada Whitlock", "Harbour"]) expect(body, path).not.toContain(word);
    }
    expect((await fresh.send(`/app/jobs/${id}`)).status).toBe(404);
  });

  it("joins as a technician through an invite and is refused the office's pages", async () => {
    const boss = await owner("boss@example.test");
    const code = /\/join\/([\w-]{16,128})/.exec(await (await boss.send("/app/team", { role: "technician" })).text())?.[1];
    const tech = new Browser();
    await tech.send("/sign-up", person("tech@example.test"));
    expect((await tech.send(`/join/${code}`, { name: "Tess" })).headers.get("location")).toBe("/app");
    for (const path of ["/app/audit", "/app/jobs/new"]) expect((await tech.send(path)).status, path).toBe(403);
    expect((await tech.send("/app/do/jobs.create", { title: "Mine" }, json)).status).toBe(403);
    expect(await tech.text("/app/team")).not.toContain("boss@example.test");
    expect(await (await tech.send("/app/team", { role: "manager" })).text()).not.toContain("/join/");
  });
});

describe("the session", () => {
  it("lives in HttpOnly cookies and ends on sign-out", async () => {
    const b = await owner("cookie@example.test");
    for (const cookie of b.set.filter((c) => c.startsWith("__Host-")))
      for (const part of ["HttpOnly", "Secure", "SameSite=Lax"]) expect(cookie).toContain(part);
    await b.send("/sign-out", {});
    expect((await b.send("/app")).headers.get("location")).toBe("/sign-in?next=%2Fapp");
  });

  it("does not say which half of a wrong sign-in was wrong", async () => {
    await owner("real@example.test");
    const main = async (email: string) => {
      const r = await new Browser().send("/sign-in", { email, password: "not the one" });
      expect(r.status).toBe(422);
      return (await r.text()).replaceAll(email, "");
    };
    expect(await main("real@example.test")).toBe(await main("none@example.test"));
  });

  it("never sends the Worker's token to the browser", async () => {
    const b = new Browser();
    await b.send("/demo", { as: "manager" });
    for (const path of ["/", "/app", "/app/jobs", "/app/team"]) expect(await b.text(path)).not.toContain("worker-token");
    expect(b.set.join()).not.toContain("worker-token");
  });
});

describe("a form", () => {
  it("is refused from another site or without an origin", async () => {
    const b = new Browser();
    expect((await b.send("/demo", { as: "manager" }, { origin: "https://evil.test" })).status).toBe(403);
    expect((await b.send("/demo", { as: "manager" }, { origin: "" })).status).toBe(403);
    expect(b.jar.size).toBe(0);
  });

  it("is refused in plain words when the photo is missing or the visitor is too fast", async () => {
    const b = new Browser();
    await b.send("/demo", { as: "manager" });
    expect((await b.send("/app/do/jobs.photo", { id: "x" }, json)).status).toBe(422);
    allowed = false;
    expect((await b.send("/app/do/stock.adjust", { id: "x", by: "1" }, json)).status).toBe(429);
  });

  it("never leads off the site after signing in", async () => {
    await owner("next@example.test");
    for (const next of ["https://evil.test", "//evil.test", "/\\evil.test"]) {
      const r = await new Browser().send("/sign-in", { email: "next@example.test", password: "long enough 1", next });
      expect(new URL(r.headers.get("location") ?? "", SITE).origin).toBe(SITE);
    }
  });
});

describe("pages", () => {
  it.each(Object.keys(SITE_PAGES))("%s has a title, a description, a share picture and one h1", async (path) => {
    const r = await new Browser().send(path);
    const body = await r.text();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(body).toMatch(/<title>[^<]{5,}<\/title>/);
    expect(body).toMatch(/og:image" content="https:\/\/tailboard\.test\/img\/share-[a-z]+\.png"/);
    expect(body.match(/<h1/g)).toHaveLength(1);
    expect(body).not.toMatch(/ style="|<script>/);
  });

  it("say so in plain words when the backend is away or accounts are off", async () => {
    const b = new Browser();
    await b.send("/demo", { as: "manager" });
    fake.down = true;
    const r = await b.send("/app");
    expect(r.status).toBe(503);
    expect(await r.text()).not.toMatch(/502|bad gateway|E_[A-Z]/);
    fake.down = false;
    accounts = "closed";
    const off = await new Browser().text("/sign-up");
    expect(off).toContain('action="/demo"');
  });

  it("offer no account anywhere while accounts are closed", async () => {
    accounts = "closed";
    const b = new Browser();
    expect((await b.send("/app")).headers.get("location")).toBe("/demo");
    for (const path of Object.keys(SITE_PAGES)) expect(await b.text(path), path).not.toMatch(/href="\/sign-(in|up)/);
    await b.send("/demo", { as: "manager" });
    for (const path of ["/app", "/app/team", "/app/account"]) expect(await b.text(path), path).not.toMatch(/href="\/sign-(in|up)/);
  });

  it("wait and open by themselves when the platform is full", async () => {
    const b = new Browser();
    await b.send("/demo", { as: "manager" });
    vi.stubGlobal("fetch", async () => Response.json({ error: "too many calls" }, { status: 429, headers: { "retry-after": "7" } }));
    const r = await b.send("/app/jobs");
    expect(r.status).toBe(429);
    expect(r.headers.get("refresh")).toBe("7");
    const body = await r.text();
    expect(body).toContain('data-wait-for="7"');
    expect(body).not.toContain("too many calls");
  });

  it("answer 404 for an unknown address", async () => {
    expect((await new Browser().send("/nothing-here")).status).toBe(404);
  });
});
