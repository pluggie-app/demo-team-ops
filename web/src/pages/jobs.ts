import { MOVES, JOB_STATES, PRIORITIES, type JobState } from "../../../core/model";
import type { JobCard, Person, Site } from "../../../core/jobs";
import { can } from "../../../core/roles";
import { addDays, dayOf, mondayOf } from "../../../core/time";
import type { Good } from "../backend";
import { attr, html, type Html, type Part } from "../html";
import { icon } from "../icons";
import type { Visit } from "../visit";
import { MOVE, PRIORITY, STATE, dayMonth, dayOfMonth, deed, firstName, hours, longDay, stamp, weekday } from "../words";
import { appPage, area, empty, face, field, input, postButton, priorityFlag, select, stateChip, ticket, when } from "../ui";

/** Every page of the app is a function from a visit to its HTML; `viewer` is set by the first call. */
export const viewerOf = (visit: Visit) => {
  if (!visit.viewer) throw new Error("a page was drawn before its data was read");
  return visit.viewer;
};

const NEXT_LOOK: Record<JobState, string> = {
  todo: "button",
  in_progress: "button primary",
  blocked: "button",
  review: "button primary",
  done: "button primary",
};

/** The moves this person may make. A signature is asked for by finishing, so it has no button of its own. */
export function movesOf(job: Pick<JobCard, "state" | "needs_sign_off" | "mine">, signs: boolean): JobState[] {
  if (!job.mine) return [];
  return MOVES[job.state].filter((to) => {
    if (to === "review") return job.needs_sign_off && !signs;
    if (to === "done") return !job.needs_sign_off || signs;
    return true;
  });
}

const moveLabel = (from: JobState, to: JobState, signs: boolean): string => {
  if (from === "blocked" && to === "in_progress") return "Carry on";
  if (from === "review" && to === "in_progress") return signs ? "Send back" : "Take it back";
  if (from === "review" && to === "done") return "Sign off";
  return MOVE[to];
};

export const moveButtons = (job: JobCard, signs: boolean, kind?: string): Html[] =>
  movesOf(job, signs)
    .toSorted((a, b) => Number(b === "done" || b === "review") - Number(a === "done" || a === "review"))
    .map((to) =>
      postButton("/app/do/jobs.move", { id: job.id, state: to }, moveLabel(job.state, to, signs), {
        kind: kind ?? (job.state === "review" && to === "in_progress" ? "button" : NEXT_LOOK[to]),
        optimistic: "move",
      }),
    );

const moveMenu = (job: JobCard, signs: boolean): Html | null => {
  const moves = moveButtons(job, signs, "menu-item");
  if (moves.length === 0) return null;
  return html`<button type="button" class="icon-button ticket-menu" popovertarget="m-${job.id}" aria-label="Move ${job.number}">${icon("more")}</button><div id="m-${job.id}" class="menu" popover>${moves}</div>`;
};

const peopleFilter = (people: Person[], chosen: string): Html =>
  html`<form class="filters" method="get" action="/app/jobs" data-filter><label class="search"><span class="sr">Find a job</span><input id="f-find" type="search" placeholder="Find a job, customer or person" data-find-box autocomplete="off"></label>
<label><span class="sr">Technician</span><select name="who" data-auto><option value="">Everybody</option>${people
    .filter((p) => p.role === "technician")
    .map((p) => html`<option value="${p.id}"${attr("selected", p.id === chosen)}>${p.name}</option>`)}</select></label><noscript><button class="button">Show</button></noscript></form>`;

export async function board(visit: Visit): Promise<string> {
  const who = visit.url.searchParams.get("who") ?? "";
  const { jobs, people } = await visit.call("jobs.board", { assignee: who });
  const viewer = viewerOf(visit);
  const today = dayOf(visit.now);
  if (!can(viewer.role, "jobs.plan")) return ownJobs(visit, jobs, today);
  const column = (state: JobState): Html => {
    const here = jobs.filter((j) => j.state === state);
    if (state === "done") here.reverse();
    return html`<section class="column c-${state}" data-column="${state}" aria-labelledby="col-${state}"><h2 id="col-${state}">${STATE[state]} <span class="tally" data-tally>${here.length}</span></h2>
<div class="stack" data-stack>${here.map((j) => ticket(j, today, { drag: movesOf(j, true).length > 0, menu: moveMenu(j, true) }))}</div></section>`;
  };
  return appPage(visit, viewer, {
    title: "Jobs",
    action: { href: "/app/jobs/new", label: "New job" },
    body: html`${peopleFilter(people, who)}${
      jobs.length === 0 && who === ""
        ? empty("No jobs on the board", "Raise the first one and it shows up here, ready to hand out.", html`<a class="button primary" href="/app/jobs/new">Raise a job</a>`)
        : html`<div class="board" data-board>${JOB_STATES.map(column)}</div><p class="no-match" data-no-match hidden>Nothing on the board matches that.</p>`
    }`,
  });
}

/** A technician gets a list in the order of the day, not a board. */
function ownJobs(visit: Visit, jobs: JobCard[], today: string): string {
  const groups: [string, JobCard[]][] = [
    ["Running late", jobs.filter((j) => j.late)],
    ["Today", jobs.filter((j) => j.day === today && j.state !== "done")],
    ["Coming up", jobs.filter((j) => j.state !== "done" && !j.late && j.day !== today)],
    ["Done in the last two weeks", jobs.filter((j) => j.state === "done")],
  ];
  return appPage(visit, viewerOf(visit), {
    title: "My jobs",
    body:
      jobs.length === 0
        ? empty("No jobs with your name on", "When the office gives you a job it lands here and in your inbox.")
        : groups
            .filter(([, list]) => list.length > 0)
            .map(([label, list]) => html`<section class="group"><h2>${label} <span class="tally">${list.length}</span></h2><div class="stack">${list.map((j) => ticket(j, today))}</div></section>`),
  });
}

export async function calendar(visit: Visit): Promise<string> {
  const today = dayOf(visit.now);
  const asked = visit.url.searchParams.get("week") ?? today;
  const from = mondayOf(/^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const [{ jobs }, open] = await Promise.all([
    visit.call("jobs.between", { from, to: addDays(from, 6) }),
    visit.call("jobs.board", {}),
  ]);
  const viewer = viewerOf(visit);
  const plans = can(viewer.role, "jobs.plan");
  const tray = plans ? open.jobs.filter((j) => j.day === null && j.state !== "done") : [];
  const slot = (day: string): Html => {
    const here = jobs.filter((j) => j.day === day);
    return html`<section class="day${day === today ? " is-today" : ""}${here.length === 0 ? " is-free" : ""}" data-day="${day}"><h2><span>${weekday(day)}</span> <b>${dayOfMonth(day)}</b><span class="sr"> ${longDay(day)}</span></h2><div class="stack" data-stack>${here.map((j) => ticket(j, today, { drag: plans && j.state !== "done", onItsDay: true }))}</div></section>`;
  };
  return appPage(visit, viewer, {
    title: "Calendar",
    sub: `${dayMonth(from)} to ${dayMonth(addDays(from, 6))}`,
    ...(plans ? { action: { href: "/app/jobs/new", label: "New job" } } : {}),
    body: html`<div class="week-bar"><a class="icon-button" href="/app/calendar?week=${addDays(from, -7)}" aria-label="The week before">${icon("left")}</a><a class="button" href="/app/calendar"${from === mondayOf(today) && html` aria-current="date"`}>This week</a><a class="icon-button" href="/app/calendar?week=${addDays(from, 7)}" aria-label="The week after">${icon("right")}</a>${plans && html`<p class="hint wide">Drag a ticket to another day to move the job.</p>`}</div>
${tray.length > 0 && html`<section class="tray"><h2>No date yet <span class="tally">${tray.length}</span></h2><div class="tray-row" data-day="">${tray.map((j) => ticket(j, today, { drag: true }))}</div></section>`}
<div class="week" data-week>${days.map(slot)}</div>`,
  });
}

interface JobValues {
  title: string;
  details: string;
  site_id: string;
  assignee: string;
  day: string;
  start: string;
  hours: number;
  priority: string;
  needs_sign_off: boolean;
}

function jobFields(v: JobValues, people: Person[], sites: Site[]): Html {
  return html`<fieldset><legend>The work</legend>
${field("What needs doing", "title", input("title", { value: v.title, required: true, max: 200, extra: html`autocomplete="off"` }))}
${field("Details for the technician", "details", area("details", v.details, 4), "What was reported, what to bring, what to check.")}
${field("Where", "site_id", select("site_id", [["", "No site"], ...sites.map((s) => [s.id, `${s.client}, ${s.name}`] as const)], v.site_id), sites.length === 0 ? "You can add customers and their sites under Customers." : undefined)}
</fieldset>
<fieldset><legend>Who and when</legend>
<div class="pair">${field("Technician", "assignee", select("assignee", [["", "Nobody yet"], ...people.filter((p) => p.role === "technician" || p.id === v.assignee).map((p) => [p.id, p.name] as const)], v.assignee))}
${field("Priority", "priority", select("priority", PRIORITIES.map((p) => [p, PRIORITY[p]] as const), v.priority))}</div>
<div class="trio">${field("Day", "day", input("day", { type: "date", value: v.day }))}
${field("Start", "start", input("start", { type: "time", value: v.start }))}
${field("Hours", "hours", input("hours", { type: "number", value: v.hours, extra: html`min="0.5" max="24" step="0.5" inputmode="decimal"` }))}</div>
<label class="tick"><input type="checkbox" name="needs_sign_off"${attr("checked", v.needs_sign_off)}><span><b>Needs sign-off</b><small>When the technician finishes, the office checks it before it closes.</small></span></label>
</fieldset>`;
}

export async function newJob(visit: Visit): Promise<string> {
  const { people, sites } = await visit.call("jobs.options", {});
  const q = visit.url.searchParams;
  const blank: JobValues = {
    title: "",
    details: "",
    site_id: q.get("site") ?? "",
    assignee: "",
    day: dayOf(visit.now),
    start: "",
    hours: 1,
    priority: "normal",
    needs_sign_off: false,
  };
  const step = (n: number) =>
    html`<li><input name="step" aria-label="Step ${n}" maxlength="200" autocomplete="off"></li>`;
  return appPage(visit, viewerOf(visit), {
    title: "New job",
    back: { href: "/app/jobs", label: "Jobs" },
    body: html`<form class="form sheet" method="post" action="/app/do/jobs.create" data-live>${jobFields(blank, people, sites)}
<fieldset><legend>Checklist</legend><ol class="steps-edit" data-steps>${[1, 2, 3].map(step)}</ol><button type="button" class="link" data-add-step>${icon("plus")} Another step</button></fieldset>
<p class="form-error" data-error hidden></p><div class="form-foot"><button class="button primary">Raise the job</button><a class="button" href="/app/jobs">Cancel</a></div></form>`,
  });
}

export async function editJob(visit: Visit, id: string): Promise<string> {
  const it = await visit.call("jobs.get", { id });
  const values: JobValues = {
    title: it.job.title,
    details: it.details,
    site_id: it.site_id,
    assignee: it.assignee_id,
    day: it.job.day ?? "",
    start: it.job.start,
    hours: it.job.hours,
    priority: it.job.priority,
    needs_sign_off: it.job.needs_sign_off,
  };
  return appPage(visit, viewerOf(visit), {
    title: `Change ${it.job.number}`,
    back: { href: `/app/jobs/${id}`, label: it.job.number },
    body: html`<form class="form sheet" method="post" action="/app/do/jobs.update" data-live><input type="hidden" name="id" value="${id}">${jobFields(values, it.people, it.sites)}
<p class="form-error" data-error hidden></p><div class="form-foot"><button class="button primary">Save changes</button><a class="button" href="/app/jobs/${id}">Cancel</a></div></form>`,
  });
}

const mapLink = (address: string): string =>
  `https://www.openstreetmap.org/search?query=${encodeURIComponent(address)}`;

type JobPage = Good<"jobs.get">["result"];

function checklist(it: JobPage): Html {
  const names = new Map(it.people.map((p) => [p.id, firstName(p.name)]));
  const row = (c: JobPage["checklist"][number]): Html => {
    const by = c.by ? names.get(c.by) : undefined;
    const label = html`<span class="box">${icon("check")}</span><span class="step-text">${c.text}</span>${by && html`<small>${by}</small>`}`;
    return html`<li data-row>${
      it.job.mine
        ? html`<form method="post" action="/app/do/jobs.check" data-live data-optimistic="check"><input type="hidden" name="id" value="${it.job.id}"><input type="hidden" name="item" value="${c.id}"><input type="hidden" name="done" value="${c.done ? "" : "on"}"><button class="step" role="checkbox" aria-checked="${c.done ? "true" : "false"}">${label}</button></form>`
        : html`<p class="step" data-done="${c.done ? "true" : "false"}">${label}</p>`
    }</li>`;
  };
  return html`<section class="panel" aria-labelledby="h-check"><h2 id="h-check">Checklist <span class="tally" data-progress>${it.job.done}/${it.job.steps}</span></h2>
${it.job.steps > 0 && html`<progress max="${it.job.steps}" value="${it.job.done}" aria-label="Steps done"></progress>`}
${it.checklist.length === 0 && html`<p class="quiet-text">No steps yet.</p>`}<ul class="checklist">${it.checklist.map(row)}</ul>
${it.job.mine && it.job.state !== "done" && html`<form class="inline-add" method="post" action="/app/do/jobs.add_step" data-live><input type="hidden" name="id" value="${it.job.id}"><label class="sr" for="f-text-step">New step</label><input id="f-text-step" name="text" required maxlength="200" placeholder="Add a step" autocomplete="off"><button class="icon-button" aria-label="Add the step">${icon("plus")}</button></form>`}</section>`;
}

function photos(it: JobPage): Html {
  return html`<section class="panel" aria-labelledby="h-photo"><h2 id="h-photo">Photos <span class="tally">${it.photos.length}</span></h2>
<div class="photos" data-photos>${it.photos.map((p) => {
    const src = p.url ?? `/img/sample-${p.sample ?? ""}.svg`;
    return html`<a class="photo" href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="${p.name}" loading="lazy" width="240" height="180"><span>${p.name}<small>${firstName(p.by)}, ${stamp(p.at)}</small></span></a>`;
  })}
${it.job.mine && html`<form class="photo-add" method="post" action="/app/do/jobs.photo" enctype="multipart/form-data" data-live data-photo><input type="hidden" name="id" value="${it.job.id}"><label>${icon("camera")}<span>Add a photo</span><input class="sr" type="file" name="file" accept="image/*" required></label><noscript><button class="button">Send it</button></noscript></form>`}</div>
${it.photos.length === 0 && !it.job.mine && html`<p class="quiet-text">No photos on this job.</p>`}</section>`;
}

function activity(it: JobPage): Html {
  return html`<section class="panel" aria-labelledby="h-log"><h2 id="h-log">Activity</h2>
${it.job.mine && html`<form class="note-form" method="post" action="/app/do/jobs.note" data-live><input type="hidden" name="id" value="${it.job.id}"><label class="sr" for="f-note">Write a note</label><textarea id="f-note" name="text" rows="2" required maxlength="1000" placeholder="Write a note for the office or the next visit"></textarea><button class="button">Add note</button></form>`}
<ol class="log">${it.activity.map((a) => {
    const d = deed(a.action, a.detail);
    return html`<li${a.action === "job.note" && html` class="log-note"`}>${face(a.who)}<div><p><b>${firstName(a.who)}</b> ${d.said}</p>${d.quote && html`<p class="log-quote">${d.quote}</p>`}<time datetime="${a.at ?? ""}">${stamp(a.at)}</time></div></li>`;
  })}</ol></section>`;
}

export async function job(visit: Visit, id: string): Promise<string> {
  const it = await visit.call("jobs.get", { id });
  const viewer = viewerOf(visit);
  const today = dayOf(visit.now);
  const signs = can(viewer.role, "requests.decide");
  const buttons = moveButtons(it.job, signs);
  const fact = (label: string, value: Part): Html => html`<div><dt>${label}</dt><dd>${value}</dd></div>`;
  return appPage(visit, viewer, {
    title: `${it.job.number} ${it.job.title}`,
    heading: it.job.title,
    back: { href: "/app/jobs", label: can(viewer.role, "jobs.plan") ? "Jobs" : "My jobs" },
    body: html`<div class="job t-${it.job.state}">
<section class="job-sheet" aria-label="Job sheet"><p class="job-top"><span class="number">${it.job.number}</span>${stateChip(it.job.state)}${priorityFlag(it.job.priority)}${it.job.late && html`<b class="late">Late</b>`}${it.may_edit && html`<a class="icon-button push" href="/app/jobs/${id}/edit" aria-label="Change this job">${icon("edit")}</a>`}</p>
${it.details && html`<p class="details">${it.details}</p>`}
<dl class="facts">${fact("When", html`${when(it.job, today)}<small>${hours(it.job.hours)} planned</small>`)}
${fact("Technician", it.job.assignee ? html`<span class="who">${face(it.job.assignee.name)}${it.job.assignee.name}</span>` : "Nobody yet")}
${
  it.site &&
  html`${fact("Site", html`<b>${it.site.client}</b><small>${it.site.name}</small>`)}${fact("Address", html`${it.site.address}<a class="link" href="${mapLink(it.site.address)}" target="_blank" rel="noopener">${icon("pin")} Map</a>`)}${it.site.phone && fact("On site", html`${it.site.contact}<a class="link" href="tel:${it.site.phone.replace(/\s/g, "")}">${icon("phone")} ${it.site.phone}</a>`)}${it.site.access_notes && fact("Getting in", it.site.access_notes)}`
}
</dl>
${it.job.state === "review" && !signs && html`<p class="callout">With the office for sign-off. You will hear in your inbox.</p>`}
${buttons.length > 0 && html`<div class="job-moves">${buttons}</div>`}</section>
<div class="job-cols"><div>${checklist(it)}${photos(it)}</div>${activity(it)}</div></div>`,
  });
}

