import type { JobCard } from "../../../core/jobs";
import { can } from "../../../core/roles";
import type { Good } from "../backend";
import { html, type Html } from "../html";
import { icon } from "../icons";
import { appPage, empty, face, postButton, ticket, when } from "../ui";
import type { Visit } from "../visit";
import { SLOT, firstName, longDay, plural, pounds, stamp } from "../words";
import { moveButtons, viewerOf } from "./jobs";

type Today = Good<"today">["result"];

/** The day sheet runs from 07:00 to 19:00 in half-hour steps. */
const OPENS = 7;
const STEPS = 24;
function place(job: JobCard): { from: number; span: number } {
  const [h = 7, m = 0] = job.start.split(":").map(Number);
  const from = Math.min(STEPS - 1, Math.max(0, Math.round((h - OPENS) * 2 + m / 30)));
  return { from: from + 1, span: Math.max(2, Math.min(STEPS - from, Math.round(job.hours * 2))) };
}

const SLOT_FROM = { early: 1, midday: 9, late: 17 } as const;

function daySheet(t: Today, nowStep: number | null): Html {
  const row = (p: Today["crew"][number]): Html => {
    const jobs = t.jobs.filter((j) => j.assignee?.id === p.id);
    const timed = jobs.filter((j) => j.start);
    return html`<div class="lane"><p class="lane-who">${face(p.name)}<span><b>${firstName(p.name)}</b><small>${p.on ? `On ${p.on.number}` : p.slots.length > 0 ? p.slots.map((s) => SLOT[s]).join(", ") : "Not on shift"}</small></span></p>
<div class="lane-track">${p.slots.map((s) => html`<span class="on-shift at-${SLOT_FROM[s]} for-8" aria-hidden="true"></span>`)}${timed.map((j) => {
      const at = place(j);
      return html`<a class="block t-${j.state}${j.late ? " is-late" : ""} at-${at.from} for-${at.span}" href="/app/jobs/${j.id}" title="${j.number} ${j.title}"><b>${j.number}</b><span>${j.title}</span></a>`;
    })}${nowStep !== null && html`<i class="now at-${nowStep}" aria-hidden="true"></i>`}</div></div>`;
  };
  return html`<section class="panel day-sheet" aria-labelledby="h-day"><h2 id="h-day">The day sheet</h2><div class="sheet-scroll" tabindex="0" role="group" aria-label="Who is where today"><div class="lanes"><div class="hours" aria-hidden="true">${[7, 9, 11, 13, 15, 17].map((h) => html`<span>${String(h).padStart(2, "0")}:00</span>`)}</div>${t.crew.map(row)}</div></div></section>`;
}

export const decision = (r: Today["requests"][number]): Html =>
  html`<div class="decide">${postButton("/app/do/requests.decide", { id: r.id, approve: "on" }, html`${icon("check")}<span>${r.kind === "sign_off" ? "Sign off" : "Approve"}</span>`, { kind: "button primary small", optimistic: "gone" })}<button type="button" class="button small" data-open="decline" data-set-id="${r.id}" data-set-summary="${r.summary}">${r.kind === "sign_off" ? "Send back" : "Decline"}</button></div>`;

export const declineDialog = (): Html =>
  html`<dialog id="decline" class="dialog" aria-labelledby="decline-title" closedby="any"><div class="dialog-head"><h2 id="decline-title">Say why</h2><button type="button" class="icon-button" data-close aria-label="Close">${icon("close")}</button></div><form method="post" action="/app/do/requests.decide" data-live data-optimistic="gone"><input type="hidden" name="id" data-fill="id"><p class="quiet-text" data-fill="summary"></p><div class="field"><label for="f-why">A line for the person who asked</label><textarea id="f-why" name="note" rows="3" maxlength="1000"></textarea></div><div class="form-foot"><button class="button danger">Turn it down</button><button type="button" class="button" data-close autofocus>Keep it open</button></div></form></dialog>`;

const figure = (n: number, label: string, tone: string, href: string): Html =>
  html`<a class="figure ${tone}" href="${href}"><b>${n}</b><span>${label}</span></a>`;

function setUp(t: Today): Html {
  const step = (done: boolean, label: string, text: string, href: string) =>
    html`<li class="${done ? "is-done" : ""}"><span class="box">${icon("check")}</span><div><a href="${href}">${label}</a><small>${text}</small></div></li>`;
  return html`<section class="panel setup"><h2>Three things and you are running</h2><ol>${step(t.setup.sites > 0, "Add a customer", "Where the work is, who lets you in, and how.", "/app/customers/new")}${step(t.setup.people > 1, "Invite your team", "Send each technician and dispatcher a link.", "/app/team")}${step(t.setup.jobs > 0, "Raise the first job", "Give it a day and a name; it lands on their phone.", "/app/jobs/new")}</ol></section>`;
}

function office(visit: Visit, t: Today): string {
  const viewer = viewerOf(visit);
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", minute: "numeric", hourCycle: "h23" }).format(visit.now);
  const [h = 0, m = 0] = clock.split(":").map(Number);
  const step = Math.floor((h - OPENS) * 2 + m / 30) + 1;
  const decide = t.requests.filter((r) => r.may_decide);
  const waiting = t.unassigned.slice(0, 5);
  const fresh = t.setup.sites === 0 || t.setup.jobs === 0 || t.setup.people < 2;
  return appPage(visit, viewer, {
    title: "Today",
    heading: longDay(t.today),
    action: { href: "/app/jobs/new", label: "New job" },
    body: html`${fresh && setUp(t)}
<div class="figures">${figure(t.jobs.length, "on today", "", "/app/calendar")}${figure(t.late.length, "running late", t.late.length > 0 ? "f-late" : "", "/app/jobs")}${figure(decide.length, "waiting for you", decide.length > 0 ? "f-wait" : "", "/app/approvals")}${figure(t.done_today, "finished", "f-done", "/app/jobs")}</div>
${t.crew.length > 0 && daySheet(t, step >= 1 && step <= STEPS ? step : null)}
<div class="today-cols">
<section class="panel" aria-labelledby="h-wait"><h2 id="h-wait">Waiting for you <span class="tally">${decide.length}</span></h2>${
      decide.length === 0
        ? html`<p class="quiet-text">Nothing to sign. Finished work and purchase requests land here.</p>`
        : html`<ul class="rows">${decide.map((r) => html`<li data-row><div><p><b>${r.job ? html`<a href="/app/jobs/${r.job}">${r.summary}</a>` : r.summary}</b></p><small>${r.who}${r.amount > 0 && `, ${pounds(r.amount)}`}, ${stamp(r.at)}</small></div>${decision(r)}</li>`)}</ul>`
    }</section>
<section class="panel" aria-labelledby="h-late"><h2 id="h-late">Running late <span class="tally">${t.late.length}</span></h2>${t.late.length === 0 ? html`<p class="quiet-text">Nothing is late.</p>` : html`<div class="stack">${t.late.slice(0, 4).map((j) => ticket(j, t.today))}</div>`}</section>
<section class="panel" aria-labelledby="h-give"><h2 id="h-give">Still to hand out <span class="tally">${t.unassigned.length}</span></h2>${waiting.length === 0 ? html`<p class="quiet-text">Every open job has a name and a day.</p>` : html`<div class="stack">${waiting.map((j) => ticket(j, t.today))}</div>`}</section>
<section class="panel" aria-labelledby="h-low"><h2 id="h-low">Running low <span class="tally">${t.low_stock.length}</span></h2>${t.low_stock.length === 0 ? html`<p class="quiet-text">The shelves are fine.</p>` : html`<ul class="rows">${t.low_stock.slice(0, 6).map((s) => html`<li><div><p><b>${s.name}</b></p><small>${s.location}</small></div><p class="low"><b>${s.quantity}</b> left, order at ${s.reorder_level}</p></li>`)}</ul><a class="link" href="/app/stock">Open the stores</a>`}</section>
</div>${declineDialog()}`,
  });
}

/** Made for one hand on a phone: the job in hand first, then the rest of the day. */
function van(visit: Visit, t: Today): string {
  const viewer = viewerOf(visit);
  const open = [...t.late, ...t.jobs.filter((j) => j.state !== "done" && !j.late)];
  const now = open.find((j) => j.state === "in_progress") ?? open.find((j) => j.state === "todo") ?? open[0];
  const rest = open.filter((j) => j !== now);
  const done = t.jobs.filter((j) => j.state === "done");
  const me = t.crew[0];
  const own = t.requests.filter((r) => r.own);
  return appPage(visit, viewer, {
    title: "Today",
    heading: `${partOfDay(visit.now)} briefing, ${firstName(viewer.name)}`,
    sub: html`${longDay(t.today)}. ${me && me.slots.length > 0 ? `You are on ${me.slots.map((s) => SLOT[s].toLowerCase()).join(" and ")}.` : "No shift booked today."}`,
    body: html`${
      now
        ? html`<section class="now-card t-${now.state}" aria-label="The job in hand"><p class="now-top"><span class="number">${now.number}</span><span>${now.state === "in_progress" ? "You are on this" : now.state === "review" ? "With the office" : "Next up"}</span></p><h2><a href="/app/jobs/${now.id}">${now.title}</a></h2>
${now.site && html`<p class="now-site"><b>${now.site.client}</b><br>${now.site.name}<br>${now.site.address}</p>`}
<p class="now-when">${when(now, t.today)}${now.steps > 0 && html` <span>${now.done} of ${plural(now.steps, "step")} done</span>`}</p>
<div class="now-moves">${now.site && html`<a class="button" href="https://www.openstreetmap.org/search?query=${encodeURIComponent(now.site.address)}" target="_blank" rel="noopener">${icon("pin")}<span>Map</span></a>`}${now.state === "todo" ? moveButtons(now, false, "button hot") : html`<a class="button hot" href="/app/jobs/${now.id}">Open the job sheet</a>`}</div></section>`
        : empty("Nothing left today", done.length > 0 ? "Every job on your sheet is done." : "The office has not given you a job for today.")
    }
${rest.length > 0 && html`<section class="group"><h2>After that <span class="tally">${rest.length}</span></h2><div class="stack">${rest.map((j) => ticket(j, t.today))}</div></section>`}
${done.length > 0 && html`<section class="group"><h2>Done today <span class="tally">${done.length}</span></h2><div class="stack">${done.map((j) => ticket(j, t.today))}</div></section>`}
${t.next.length > 0 && html`<section class="group"><h2>Coming up</h2><div class="stack">${t.next.map((j) => ticket(j, t.today))}</div></section>`}
${own.length > 0 && html`<section class="group"><h2>You asked for</h2><ul class="rows">${own.map((r) => html`<li><div><p><b>${r.summary}</b></p><small>Waiting since ${stamp(r.at)}</small></div></li>`)}</ul></section>`}
<p class="group"><a class="button" href="/app/approvals/new">${icon("plus")}<span>Ask for parts or time off</span></a></p>`,
  });
}

function partOfDay(now: Date): string {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(now));
  return h < 12 ? "Morning" : h < 17 ? "Afternoon" : "Evening";
}

export async function today(visit: Visit): Promise<string> {
  const t = await visit.call("today", {});
  return can(viewerOf(visit).role, "jobs.see_all") ? office(visit, t) : van(visit, t);
}
