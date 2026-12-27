import { AuthError, CallError, signIn, signOut, signUp } from "./backend";
import { REASONS, type Reason } from "../../core/errors";
import { ACTIONS } from "./actions";
import * as desk from "./pages/desk";
import { demoPage, joinPage, nextOf, signInPage, signUpPage, welcomePage } from "./pages/door";
import * as jobs from "./pages/jobs";
import { notFound, SITE_PAGES } from "./pages/site";
import { today } from "./pages/today";
import { trouble } from "./ui";
import { Env, Visit, type Theme } from "./visit";
import { REFUSALS } from "./words";

const MAX_BODY = 2_000_000;

const HEADERS: Record<string, string> = {
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob: https://pluggie.app; connect-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cross-origin-opener-policy": "same-origin",
};

type AppRoute = (visit: Visit, id: string) => Promise<string>;
const APP: readonly [RegExp, AppRoute][] = [
  [/^\/app$/, today],
  [/^\/app\/jobs$/, jobs.board],
  [/^\/app\/jobs\/new$/, jobs.newJob],
  [/^\/app\/jobs\/([\w-]{1,64})$/, jobs.job],
  [/^\/app\/jobs\/([\w-]{1,64})\/edit$/, jobs.editJob],
  [/^\/app\/calendar$/, jobs.calendar],
  [/^\/app\/customers$/, desk.customers],
  [/^\/app\/customers\/new$/, (v) => desk.customer(v, null)],
  [/^\/app\/customers\/([\w-]{1,64})$/, desk.customer],
  [/^\/app\/shifts$/, desk.shifts],
  [/^\/app\/stock$/, desk.stock],
  [/^\/app\/stock\/new$/, desk.newItem],
  [/^\/app\/approvals$/, desk.approvals],
  [/^\/app\/approvals\/new$/, desk.newRequest],
  [/^\/app\/inbox$/, desk.inbox],
  [/^\/app\/audit$/, desk.audit],
  [/^\/app\/team$/, (v) => desk.team(v)],
  [/^\/app\/account$/, desk.account],
];

const page = (visit: Visit, body: string, status = 200): Response =>
  visit.answer(body, status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": visit.url.pathname.startsWith("/app") || visit.signedIn ? "private, no-store" : "no-cache",
  });

/** Some refusals are really a wrong door: signed out, an expired sample, or no company yet. */
function doorFor(visit: Visit, reason: CallError["reason"]): string | null {
  if (reason === "signed_out") return visit.accountsOpen ? `/sign-in?next=${encodeURIComponent(nextOf(visit.url.pathname))}` : "/demo";
  if (reason === "demo_over") return "/demo?over=1";
  if (reason === "no_workspace") return "/welcome";
  return null;
}

const TROUBLE: Partial<Record<Reason, string>> = {
  not_allowed: "Not on your sheet",
  not_found: "No such page",
};

/** A full line clears by itself, so the page asks again when the platform said it may. */
function busyPage(visit: Visit, wait: number | null): Response {
  const seconds = Math.min(Math.max(wait ?? 15, 2), 60);
  const text = `A lot of people are here right now. This page opens by itself in about ${seconds} seconds.`;
  const response = page(visit, trouble(visit, "Busy, trying again", text, 429, true, seconds), 429);
  response.headers.set("retry-after", String(seconds));
  response.headers.set("refresh", String(seconds));
  return response;
}

async function appPage(visit: Visit): Promise<Response> {
  for (const [path, draw] of APP) {
    const found = path.exec(visit.url.pathname);
    if (!found) continue;
    try {
      return page(visit, await draw(visit, found[1] ?? ""));
    } catch (err) {
      if (!(err instanceof CallError)) throw err;
      const door = doorFor(visit, err.reason);
      if (door) {
        if (err.reason === "demo_over") visit.leaveGuest();
        return visit.go(door);
      }
      if (err.reason === "busy") return busyPage(visit, err.wait);
      const retry = err.reason === "backend";
      const title = TROUBLE[err.reason] ?? "The line is down";
      return page(visit, trouble(visit, title, REFUSALS[err.reason], REASONS[err.reason], retry), REASONS[err.reason]);
    }
  }
  return page(visit, trouble(visit, "No such page", "There is nothing at this address.", 404, false), 404);
}

const formOf = async (request: Request): Promise<FormData> => {
  const size = Number(request.headers.get("content-length") ?? 0);
  if (size > MAX_BODY) throw new CallError("bad_photo");
  return request.formData();
};
const word = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
};

/** The page a form was on, for a browser without our script. */
function cameFrom(visit: Visit): string {
  const from = visit.request.headers.get("referer");
  if (!from || !URL.canParse(from)) return "/app";
  const url = new URL(from);
  return url.origin === visit.url.origin ? url.pathname + url.search : "/app";
}

async function act(visit: Visit, name: string): Promise<Response> {
  const handler = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : undefined;
  try {
    if (!handler) throw new CallError("not_found");
    if (!(await visit.within("WRITE_LIMIT"))) throw new CallError("busy");
    const out = await handler(visit, await formOf(visit.request));
    if (visit.wantsJson) return visit.json({ ok: true, ...out });
    if (out.message) visit.note(out.message);
    return visit.go(out.to ?? cameFrom(visit));
  } catch (err) {
    if (!(err instanceof CallError)) throw err;
    const message = REFUSALS[err.reason];
    const to = doorFor(visit, err.reason);
    if (visit.wantsJson)
      return visit.json({ ok: false, message, fields: err.fields, ...(to ? { to } : {}) }, REASONS[err.reason]);
    visit.note(message, true);
    return visit.go(to ?? cameFrom(visit));
  }
}

async function enter(visit: Visit, kind: "sign-in" | "sign-up"): Promise<Response> {
  const form = await formOf(visit.request);
  const next = nextOf(form.get("next"));
  const tried = { email: word(form, "email"), name: word(form, "name") };
  const again = kind === "sign-in" ? signInPage : signUpPage;
  if (!(await visit.within("AUTH_LIMIT"))) return page(visit, again(visit, next, { ...tried, problem: "slow_down" }), 429);
  const secret = form.get("password");
  const password = typeof secret === "string" ? secret : "";
  try {
    visit.startSession(
      kind === "sign-in"
        ? await signIn(visit.env, { email: tried.email, password })
        : await signUp(visit.env, { ...tried, password }),
    );
  } catch (err) {
    if (!(err instanceof AuthError)) throw err;
    return page(visit, again(visit, next, { ...tried, problem: err.problem }), err.problem === "backend" ? 503 : 422);
  }
  return visit.go(next);
}

async function openDemo(visit: Visit): Promise<Response> {
  const as = word(await formOf(visit.request), "as") === "technician" ? "technician" : "manager";
  if (visit.guest) {
    // An open sample is kept: coming back should not throw away what the visitor changed.
    visit.startGuest({ ...visit.guest, as });
    try {
      await visit.call("inbox.list", {});
      return visit.go("/app");
    } catch (err) {
      if (!(err instanceof CallError) || err.reason !== "demo_over") throw err;
    }
  }
  if (!(await visit.within("DEMO_LIMIT"))) return page(visit, demoPage(visit, REFUSALS.busy), 429);
  try {
    visit.startGuest({ ...(await visit.call("demo.start", {}, true)), as });
    return visit.go("/app");
  } catch (err) {
    if (!(err instanceof CallError)) throw err;
    return page(visit, demoPage(visit, REFUSALS[err.reason]), REASONS[err.reason]);
  }
}

async function setUp(visit: Visit): Promise<Response> {
  const form = await formOf(visit.request);
  const [company, trade, name] = [word(form, "company"), word(form, "trade"), word(form, "name")];
  try {
    await visit.call("workspace.open", { company, trade: trade as "other", name }, true);
    return visit.go("/app");
  } catch (err) {
    if (!(err instanceof CallError)) throw err;
    if (err.reason === "signed_out") return visit.go("/sign-in?next=/welcome");
    if (err.reason === "already_member") return visit.go("/app");
    return page(visit, welcomePage(visit, { name, error: REFUSALS[err.reason] }, trade, company), REASONS[err.reason]);
  }
}

async function join(visit: Visit, code: string): Promise<Response> {
  try {
    const invite = await visit.call("invites.peek", { code }, true);
    if (visit.request.method !== "POST") return page(visit, joinPage(visit, code, invite));
    const name = word(await formOf(visit.request), "name");
    try {
      await visit.call("invites.accept", { code, name }, true);
      visit.leaveGuest();
      return visit.go("/app");
    } catch (err) {
      if (!(err instanceof CallError)) throw err;
      return page(visit, joinPage(visit, code, invite, { name, error: REFUSALS[err.reason] }), REASONS[err.reason]);
    }
  } catch (err) {
    if (!(err instanceof CallError)) throw err;
    return page(visit, trouble(visit, "This invite does not work", REFUSALS[err.reason], REASONS[err.reason], err.reason === "backend"), REASONS[err.reason]);
  }
}

async function contact(visit: Visit): Promise<Response> {
  const form = await formOf(visit.request);
  const sent = {
    name: word(form, "name"),
    email: word(form, "email"),
    company: word(form, "company"),
    message: word(form, "message"),
  };
  const draw = SITE_PAGES["/contact"];
  if (!draw) throw new Error("the contact page is missing");
  try {
    if (!(await visit.within("AUTH_LIMIT"))) throw new CallError("busy");
    await visit.call("contact.send", sent, true);
    visit.note("Got it. Your message is with us.");
    return visit.go("/contact");
  } catch (err) {
    if (!(err instanceof CallError)) throw err;
    return page(visit, draw(visit, { ...sent, error: REFUSALS[err.reason] }), REASONS[err.reason]);
  }
}

async function invite(visit: Visit): Promise<Response> {
  const role = word(await formOf(visit.request), "role");
  try {
    if (!(await visit.within("WRITE_LIMIT"))) throw new CallError("busy");
    const made = await visit.call("invites.create", { role: role as "technician" });
    return page(visit, await desk.team(visit, `${visit.url.origin}/join/${made.code}`));
  } catch (err) {
    if (!(err instanceof CallError)) throw err;
    visit.note(REFUSALS[err.reason], true);
    return visit.go(doorFor(visit, err.reason) ?? "/app/team");
  }
}

async function posted(visit: Visit): Promise<Response> {
  const { pathname } = visit.url;
  if (visit.request.headers.get("origin") !== visit.url.origin)
    return page(visit, trouble(visit, "That did not come from here", "Open the page again and send the form from there.", 403, false), 403);
  const doing = /^\/app\/do\/([a-z_.]{1,40})$/.exec(pathname)?.[1];
  if (doing) return act(visit, doing);
  const code = /^\/join\/([\w-]{16,128})$/.exec(pathname)?.[1];
  if (code) return join(visit, code);
  switch (pathname) {
    case "/app/team":
      return invite(visit);
    case "/sign-in":
      return enter(visit, "sign-in");
    case "/sign-up":
      return enter(visit, "sign-up");
    case "/sign-out":
      // The session ends on this device even when the sign-in service cannot be told.
      if (visit.refreshToken)
        await signOut(visit.env, visit.refreshToken).catch((err: unknown) => console.error("sign-out", String(err)));
      visit.endSession();
      visit.leaveGuest();
      return visit.go("/");
    case "/demo":
      return openDemo(visit);
    case "/demo/as": {
      if (!visit.guest) return visit.go("/demo");
      const as = word(await formOf(visit.request), "as") === "technician" ? "technician" : "manager";
      visit.startGuest({ ...visit.guest, as });
      return visit.go("/app");
    }
    case "/demo/leave":
      visit.leaveGuest();
      return visit.go(visit.hasAccount ? "/app" : "/");
    case "/welcome":
      return setUp(visit);
    case "/contact":
      return contact(visit);
    case "/theme": {
      const form = await formOf(visit.request);
      const theme = word(form, "theme");
      visit.setTheme(theme === "light" || theme === "dark" ? (theme satisfies Theme) : "system");
      return visit.wantsJson ? visit.json({ ok: true, message: "" }) : visit.go(cameFrom(visit));
    }
    default:
      return page(visit, notFound(visit), 404);
  }
}

async function viewed(visit: Visit): Promise<Response> {
  const { pathname } = visit.url;
  if (pathname === "/app" || pathname.startsWith("/app/")) {
    if (!visit.signedIn) return visit.go(doorFor(visit, "signed_out") ?? "/");
    return appPage(visit);
  }
  const code = /^\/join\/([\w-]{16,128})$/.exec(pathname)?.[1];
  if (code) return join(visit, code);
  const next = nextOf(visit.url.searchParams.get("next"));
  const closed = visit.accountsOpen ? {} : { problem: "off" as const };
  switch (pathname) {
    case "/sign-in":
      return visit.hasAccount ? visit.go(next) : page(visit, signInPage(visit, next, closed));
    case "/sign-up":
      return visit.hasAccount ? visit.go(next) : page(visit, signUpPage(visit, next, closed));
    case "/demo":
      return page(visit, demoPage(visit, visit.url.searchParams.has("over") ? REFUSALS.demo_over : undefined));
    case "/welcome":
      return visit.hasAccount ? page(visit, welcomePage(visit)) : visit.go("/sign-up");
    case "/robots.txt":
      return visit.answer(`User-agent: *\nDisallow: /app\nDisallow: /join\nSitemap: ${visit.url.origin}/sitemap.xml\n`, 200, {
        "content-type": "text/plain; charset=utf-8",
      });
    case "/sitemap.xml":
      return visit.answer(
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(SITE_PAGES)
          .map((p) => `<url><loc>${visit.url.origin}${p}</loc></url>`)
          .join("")}</urlset>`,
        200,
        { "content-type": "application/xml" },
      );
  }
  const draw = Object.hasOwn(SITE_PAGES, pathname) ? SITE_PAGES[pathname] : undefined;
  return draw ? page(visit, draw(visit)) : page(visit, notFound(visit), 404);
}

export async function handle(request: Request, bindings: unknown): Promise<Response> {
  const visit = new Visit(request, Env.parse(bindings));
  let response: Response;
  try {
    if (request.method === "POST") response = await posted(visit);
    else if (request.method === "GET" || request.method === "HEAD") response = await viewed(visit);
    else response = new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD, POST" } });
  } catch (err) {
    console.error("request failed", err);
    response = visit.wantsJson
      ? visit.json({ ok: false, message: REFUSALS.backend }, 503)
      : page(visit, trouble(visit, "The line is down", REFUSALS.backend, 503, request.method === "GET"), 503);
  }
  for (const [name, value] of Object.entries(HEADERS)) response.headers.set(name, value);
  return response;
}
