import { TRADES } from "../../../core/model";
import type { AuthProblem } from "../backend";
import { html, type Html, type Part } from "../html";
import { icon } from "../icons";
import { field, input, select, sitePage } from "../ui";
import type { Visit } from "../visit";
import { AUTH_PROBLEMS, PRODUCT, ROLE, ROLE_ABOUT, TRADE } from "../words";

export interface Tried {
  email?: string;
  name?: string;
  problem?: AuthProblem;
  /** A sentence for anything else that went wrong. */
  error?: string;
}

/** Only pages of this app: anything else would let a link send people away after signing in. */
export const nextOf = (value: unknown): string =>
  typeof value === "string" && /^\/(app|join|welcome)(\/[\w/-]*)?$/.test(value) ? value : "/app";

const door = (title: string, lead: Part, body: Part, side: Part): Html =>
  html`<div class="door-page"><section class="door-card"><h1>${title}</h1>${lead && html`<p class="lead">${lead}</p>`}${body}</section><aside class="door-side" aria-label="About the sample company">${side}</aside></div>`;

const demoSide = (): Html =>
  html`<div class="hazard" aria-hidden="true"></div><h2>Just looking?</h2><p>Open a sample company with a full day on the board. It is yours alone, needs no email, and is wiped after a day.</p><form method="post" action="/demo"><button class="button hot" name="as" value="manager">Open it as the manager</button><button class="button" name="as" value="technician">Open it as a technician</button></form>`;

const problem = (t: Tried): Html | null => {
  const words = t.error ?? (t.problem ? AUTH_PROBLEMS[t.problem] : "");
  return words ? html`<p class="form-error" role="alert">${icon("alert")}<span>${words}</span></p>` : null;
};

const mail = (t: Tried): Html =>
  field("Email", "email", input("email", { type: "email", value: t.email ?? "", required: true, max: 200, extra: html`autocomplete="email" inputmode="email"` }));

const nextField = (next: string): Html => html`<input type="hidden" name="next" value="${next}">`;
const query = (next: string): string => (next === "/app" ? "" : `?next=${encodeURIComponent(next)}`);

export const signInPage = (visit: Visit, next: string, t: Tried = {}): string =>
  sitePage(visit, {
    title: "Sign in",
    description: `Sign in to ${PRODUCT}.`,
    body: door(
      "Sign in",
      null,
      html`${problem(t)}<form class="form" method="post" action="/sign-in">${nextField(next)}${mail(t)}${field("Password", "password", input("password", { type: "password", required: true, max: 200, extra: html`autocomplete="current-password"` }))}<button class="button primary big">Sign in</button></form><p class="quiet-text"><a href="/help#password">Forgotten your password?</a></p><p>New here? <a href="/sign-up${query(next)}">Create an account</a></p>`,
      demoSide(),
    ),
  });

export const signUpPage = (visit: Visit, next: string, t: Tried = {}): string =>
  sitePage(visit, {
    title: "Create an account",
    description: `Start your own company in ${PRODUCT}, or join one you were invited to.`,
    body: door(
      "Create an account",
      next.startsWith("/join/") ? "One step before you join your team." : "Then you name your company and add the first job.",
      html`${problem(t)}<form class="form" method="post" action="/sign-up">${nextField(next)}${field("Your name", "name", input("name", { value: t.name ?? "", required: true, max: 120, extra: html`autocomplete="name"` }))}${mail(t)}${field("Password", "password", input("password", { type: "password", required: true, max: 200, hint: true, extra: html`autocomplete="new-password" minlength="10"` }), "At least 10 characters. Three words you will remember work well.")}<p class="small-print">By creating an account you accept the <a href="/terms">terms</a> and have read the <a href="/privacy">privacy page</a>. We send no email.</p><button class="button primary big">Create account</button></form><p>Already have one? <a href="/sign-in${query(next)}">Sign in</a></p>`,
      demoSide(),
    ),
  });

export const demoPage = (visit: Visit, error?: string): string =>
  sitePage(visit, {
    title: "Try the demo",
    description: `Open a sample company in ${PRODUCT} as the manager or as a technician. No email, no password.`,
    body: html`<section class="demo-page wrap"><h1>Pick a seat</h1><p class="lead">We set up a working building-services firm for you alone: six people, their customers, two weeks of jobs, a stores and a few things that have gone wrong.</p>${problem(error ? { error } : {})}
<form method="post" action="/demo" class="seats" data-wait="Setting out the job sheets"><button class="seat" name="as" value="manager"><span class="seat-tag">The office</span><b>Manager</b><span>See the whole day, hand out work, sign off what comes back and check who changed what.</span><i>Take this seat ${icon("right")}</i></button><button class="seat seat-van" name="as" value="technician"><span class="seat-tag">The van</span><b>Technician</b><span>One job at a time, on a phone: directions, checklist, photos, and a button to finish.</span><i>Take this seat ${icon("right")}</i></button></form>
<ul class="promises"><li>You can swap seats at any time.</li><li>Nobody else sees what you change.</li><li>It is wiped 24 hours after you open it.</li></ul></section>`,
  });

export const welcomePage = (visit: Visit, t: Tried = {}, trade = "heating", company = ""): string =>
  sitePage(visit, {
    title: "Set up your company",
    body: door(
      "Set up your company",
      "You will be its manager. Everybody else joins with a link from you.",
      html`${problem(t)}<form class="form" method="post" action="/welcome">${field("Company name", "company", input("company", { value: company, required: true, max: 160, extra: html`autocomplete="organization"` }))}${field("Trade", "trade", select("trade", TRADES.map((v) => [v, TRADE[v]] as const), trade))}${field("Your name", "name", input("name", { value: t.name ?? visit.accountName, required: true, max: 120, extra: html`autocomplete="name"` }))}<button class="button primary big">Open the company</button></form><form method="post" action="/sign-out"><button class="link">Sign out</button></form>`,
      html`<div class="hazard" aria-hidden="true"></div><h2>Were you invited?</h2><p>Open the link your manager sent you instead. It puts you in their company with the right role.</p>`,
    ),
  });

export const joinPage = (
  visit: Visit,
  code: string,
  invite: { company: string; role: keyof typeof ROLE },
  t: Tried = {},
): string => {
  const next = `/join/${code}`;
  return sitePage(visit, {
    title: `Join ${invite.company}`,
    body: door(
      `Join ${invite.company}`,
      html`You are invited as a <b>${ROLE[invite.role].toLowerCase()}</b>. ${ROLE_ABOUT[invite.role]}`,
      visit.hasAccount
        ? html`${problem(t)}<form class="form" method="post" action="${next}">${field("Your name on the sheets", "name", input("name", { value: t.name ?? visit.accountName, required: true, max: 120, extra: html`autocomplete="name"` }))}<button class="button primary big">Join the team</button></form>`
        : html`<p class="row"><a class="button primary big" href="/sign-up?next=${encodeURIComponent(next)}">Create an account</a><a class="button big" href="/sign-in?next=${encodeURIComponent(next)}">I have one</a></p>`,
      html`<div class="hazard" aria-hidden="true"></div><h2>What happens next</h2><p>Your jobs and shifts show up under your name, and the office sees you on the board. The link works once.</p>`,
    ),
  });
};
