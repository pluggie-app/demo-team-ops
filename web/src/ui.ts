import type { Viewer } from "../../core/api";
import type { JobCard } from "../../core/jobs";
import { can, type Permission } from "../../core/roles";
import { VERSION } from "./build";
import { attr, html, type Html, type Part } from "./html";
import { icon, mark, type IconName } from "./icons";
import type { Visit } from "./visit";
import { PRIORITY, PRODUCT, ROLE, STATE, firstName, hours, initials, nearDay } from "./words";

export interface Page {
  title: string;
  body: Part;
  description?: string;
  status?: number;
  /** The share picture, a file in `static/img`. */
  share?: string;
}

const asset = (path: string): string => `${path}?v=${VERSION}`;

function shell(visit: Visit, page: Page, inner: Html, kind: "app" | "site"): string {
  const full = page.title === PRODUCT ? PRODUCT : `${page.title} · ${PRODUCT}`;
  const about =
    page.description ??
    "Job sheets, shifts, stock and sign-off for field service teams, from the office to the van.";
  const share = `${visit.url.origin}/img/${page.share ?? "share-home.png"}`;
  return `<!doctype html>${html`<html lang="en-GB" data-theme="${visit.theme}" class="${kind}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="${visit.theme === "system" ? "light dark" : visit.theme}">
<title>${full}</title>
<meta name="description" content="${about}">
<meta name="theme-color" content="#0f3d33">
${
  kind === "app"
    ? html`<meta name="robots" content="noindex">`
    : html`<link rel="canonical" href="${visit.url.origin}${visit.url.pathname}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${PRODUCT}">
<meta property="og:title" content="${full}">
<meta property="og:description" content="${about}">
<meta property="og:url" content="${visit.url.origin}${visit.url.pathname}">
<meta property="og:image" content="${share}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">`
}
<link rel="icon" href="/img/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/img/icon-180.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/fonts/display-800.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/text-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset("/app.css")}">
<script type="module" src="${asset("/app.js")}"></script>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
${inner}
<div id="toasts" class="toasts" role="status" aria-live="polite">${
    visit.flash &&
    html`<p class="toast${visit.flash.bad ? " toast-bad" : ""}" data-toast>${visit.flash.text}</p>`
  }</div>
</body>
</html>`.text}`;
}

export const brand = (href: string): Html =>
  html`<a class="brand" href="${href}">${mark()}<span>${PRODUCT}</span></a>`;

/* The app */

interface Place {
  path: string;
  label: string;
  icon: IconName;
  needs?: Permission;
}
const PLACES: readonly Place[] = [
  { path: "/app", label: "Today", icon: "today" },
  { path: "/app/jobs", label: "Jobs", icon: "board" },
  { path: "/app/calendar", label: "Calendar", icon: "calendar" },
  { path: "/app/stock", label: "Stores", icon: "stock" },
  { path: "/app/approvals", label: "Approvals", icon: "approvals" },
  { path: "/app/shifts", label: "Shifts", icon: "shifts" },
  { path: "/app/customers", label: "Customers", icon: "customers", needs: "jobs.see_all" },
  { path: "/app/audit", label: "Audit trail", icon: "audit", needs: "audit.read" },
  { path: "/app/team", label: "Team", icon: "team" },
];
/** The four places in the bar at the bottom of a phone; the rest sit behind "More". */
const THUMB = ["/app", "/app/jobs", "/app/stock", "/app/inbox"];

const inboxPlace: Place = { path: "/app/inbox", label: "Inbox", icon: "inbox" };

const current = (visit: Visit, place: Place): boolean =>
  place.path === "/app"
    ? visit.url.pathname === "/app"
    : visit.url.pathname === place.path || visit.url.pathname.startsWith(`${place.path}/`);

const placeLink = (visit: Visit, place: Place, unread = 0): Html =>
  html`<a href="${place.path}" class="place"${current(visit, place) && html` aria-current="page"`}>${icon(place.icon)}<span>${place.label}</span>${
    unread > 0 && html`<b class="count" aria-label="${unread} unread">${unread > 99 ? "99+" : unread}</b>`
  }</a>`;

export const postButton = (
  action: string,
  fields: Record<string, string>,
  label: Part,
  options: { kind?: string; optimistic?: string; name?: string; disabled?: boolean } = {},
): Html =>
  html`<form method="post" action="${action}" data-live${options.optimistic && html` data-optimistic="${options.optimistic}"`}>${Object.entries(
    fields,
  ).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<button class="${options.kind ?? "button"}"${
    options.name && html` aria-label="${options.name}" title="${options.name}"`
  }${attr("disabled", options.disabled ?? false)}>${label}</button></form>`;

function demoBar(viewer: Viewer, accountsOpen: boolean): Html {
  const as = viewer.role === "technician" ? "technician" : "manager";
  const left = viewer.demo_ends ? Math.max(1, Math.round((Date.parse(viewer.demo_ends) - Date.now()) / 3_600_000)) : 0;
  const side = (role: "manager" | "technician", label: string) =>
    html`<form method="post" action="/demo/as"><input type="hidden" name="as" value="${role}"><button${as === role && html` aria-pressed="true"`}>${label}</button></form>`;
  return html`<div class="demo-bar"><p><strong>Sample company.</strong> <span class="wide">Yours alone, and wiped in ${hours(left)}.</span></p>
<div class="switch" role="group" aria-label="See it as">${side("manager", "Office")}${side("technician", "Van")}</div>
${accountsOpen && html`<a class="wide" href="/sign-up">Start your own</a>`}
<form method="post" action="/demo/leave"><button class="plain">Leave</button></form></div>`;
}

export interface AppPage extends Page {
  /** The one main action, shown top right on a desk and as a round button on a phone. */
  action?: { href: string; label: string };
  back?: { href: string; label: string };
  heading?: Part;
  sub?: Part;
}

export function appPage(visit: Visit, viewer: Viewer, page: AppPage): string {
  const places = PLACES.filter((p) => !p.needs || can(viewer.role, p.needs));
  const thumb = [...places, inboxPlace].filter((p) => THUMB.includes(p.path));
  const rest = places.filter((p) => !THUMB.includes(p.path));
  const account: Place = { path: "/app/account", label: "Account", icon: "account" };
  return shell(
    visit,
    page,
    html`<div class="frame">
<header class="side">
${brand("/app")}
<p class="company">${viewer.company}</p>
<nav aria-label="Main" data-nav>${places.map((p) => placeLink(visit, p))}${placeLink(visit, inboxPlace, viewer.unread)}</nav>
<a class="me" href="/app/account"${current(visit, account) && html` aria-current="page"`}>${face(viewer.name)}<span><b>${viewer.name}</b><small>${ROLE[viewer.role]}</small></span></a>
</header>
<div class="stage">
${viewer.demo && demoBar(viewer, visit.accountsOpen)}
<main id="main" tabindex="-1" data-title="${page.title}">
<div class="head">
${page.back && html`<a class="back" href="${page.back.href}">${icon("left")}<span>${page.back.label}</span></a>`}
<div class="head-row"><div><h1>${page.heading ?? page.title}</h1>${page.sub && html`<p class="sub">${page.sub}</p>`}</div>
${page.action && html`<a class="button primary main-action" href="${page.action.href}">${icon("plus")}<span>${page.action.label}</span></a>`}</div>
</div>
${page.body}
</main>
</div>
<nav class="thumb" aria-label="Quick" data-nav>${thumb.map((p) => placeLink(visit, p, p.path === "/app/inbox" ? viewer.unread : 0))}
<button type="button" class="place" popovertarget="more">${icon("more")}<span>More</span></button></nav>
<div id="more" class="sheet-menu" popover data-nav><p class="company">${viewer.company}</p>${rest.map((p) => placeLink(visit, p))}${placeLink(visit, account)}</div>
</div>`,
    "app",
  );
}

/** A page of the app with nobody in it: a refusal, or the backend out of reach. */
export function trouble(visit: Visit, title: string, text: string, status: number, retry: boolean, wait?: number): string {
  return shell(
    visit,
    { title, body: null, status },
    html`<main id="main" class="lone" tabindex="-1" data-title="${title}"${wait !== undefined && html` data-wait-for="${wait}"`}><div class="lone-card">${mark()}<h1>${title}</h1><p>${text}</p>
<p class="row">${retry && html`<a class="button primary" href="${visit.url.pathname}${visit.url.search}">Try again</a>`}<a class="button" href="${visit.signedIn ? "/app" : "/"}">${visit.signedIn ? "Back to today" : "Home page"}</a></p></div></main>`,
    "app",
  );
}

/* The public site */

const SITE_NAV = [
  ["/features", "Features"],
  ["/industries", "Industries"],
  ["/pricing", "Pricing"],
  ["/help", "Help"],
] as const;

export function sitePage(visit: Visit, page: Page): string {
  const here = visit.url.pathname;
  const link = ([href, label]: readonly [string, string]) =>
    html`<a href="${href}"${here === href && html` aria-current="page"`}>${label}</a>`;
  const door = visit.signedIn
    ? html`<a class="button primary" href="/app">Open ${PRODUCT}</a>`
    : html`${visit.accountsOpen && html`<a class="quiet" href="/sign-in">Sign in</a>`}<a class="button primary" href="/demo">Try the demo</a>`;
  return shell(
    visit,
    page,
    html`<header class="top"><div class="wrap">${brand("/")}
<nav class="top-nav" aria-label="Main">${SITE_NAV.map(link)}</nav>
<div class="door">${door}</div>
<button type="button" class="menu-button" popovertarget="site-menu" aria-label="Menu">${icon("more")}</button>
<div id="site-menu" class="sheet-menu" popover>${SITE_NAV.map(link)}${link(["/about", "About"])}${link(["/contact", "Contact"])}${
      visit.signedIn || !visit.accountsOpen ? null : link(["/sign-in", "Sign in"])
    }</div>
</div></header>
<main id="main" tabindex="-1">${page.body}</main>
<footer class="foot"><div class="hazard" aria-hidden="true"></div><div class="wrap">
<div class="foot-brand">${brand("/")}<p>The briefing at the back of the van, on everybody’s phone.</p></div>
<nav aria-label="Product"><h2>Product</h2>${SITE_NAV.slice(0, 3).map(link)}${link(["/demo", "Try the demo"])}</nav>
<nav aria-label="Company"><h2>Company</h2>${link(["/about", "About"])}${link(["/contact", "Contact"])}${link(["/help", "Help"])}</nav>
<nav aria-label="Small print"><h2>Small print</h2>${link(["/privacy", "Privacy"])}${link(["/terms", "Terms"])}${link(["/built-on-pluggie", "Built on Pluggie"])}</nav>
<p class="foot-note">${PRODUCT} is a demonstration product. It takes no payments, and every company in it is made up.</p>
</div></footer>`,
    "site",
  );
}

/* Pieces */

const FACES = 6;
export function face(name: string): Html {
  const shade = [...name].reduce((n, c) => n + c.charCodeAt(0), 0) % FACES;
  return html`<span class="face face-${shade}" aria-hidden="true">${initials(name)}</span>`;
}

export const empty = (title: string, text: string, action?: Part): Html =>
  html`<div class="empty"><svg viewBox="0 0 120 80" aria-hidden="true"><path class="e-back" d="M22 14h70v58H22z"/><path class="e-front" d="M30 8h70v58H30z"/><path class="e-line" d="M40 22h34M40 33h50M40 44h42"/><path class="e-clip" d="M55 3h20v9H55z"/></svg><h3>${title}</h3><p>${text}</p>${action}</div>`;

export const stateChip = (state: JobCard["state"]): Html =>
  html`<span class="chip s-${state}">${STATE[state]}</span>`;

export const priorityFlag = (priority: string): Html | null =>
  priority === "urgent" || priority === "high"
    ? html`<span class="flag p-${priority}">${PRIORITY[priority]}</span>`
    : null;

export const when = (job: Pick<JobCard, "day" | "start">, today: string): string =>
  job.day ? `${nearDay(job.day, today)}${job.start ? ` ${job.start}` : ""}` : "No date yet";

/** One job as a ticket: the same shape on the board, the calendar and today's page. */
export function ticket(job: JobCard, today: string, options: { drag?: boolean; menu?: Part; onItsDay?: boolean } = {}): Html {
  const time = options.onItsDay ? job.start || "Any time" : when(job, today);
  return html`<article class="ticket t-${job.state}${job.late ? " is-late" : ""}" data-row data-job="${job.id}"${options.drag && html` draggable="true"`} data-find="${`${job.number} ${job.title} ${job.site?.client ?? ""} ${job.assignee?.name ?? ""}`.toLowerCase()}">
<p class="ticket-top"><span class="number">${job.number}</span>${priorityFlag(job.priority)}<span class="ticket-when">${job.late && html`<b class="late">Late</b> `}${time}</span></p>
<h3><a href="/app/jobs/${job.id}">${job.title}</a></h3>
${job.site && html`<p class="ticket-site">${job.site.client}, ${job.site.name}</p>`}
<p class="ticket-foot">${job.assignee ? html`${face(job.assignee.name)}<span>${firstName(job.assignee.name)}</span>` : html`<span class="nobody">Nobody yet</span>`}${
    job.steps > 0 && html`<span class="steps">${icon("check")}${job.done}/${job.steps}</span>`
  }</p>${options.menu}</article>`;
}

export const field = (
  label: string,
  name: string,
  control: Part,
  hint?: string,
): Html =>
  html`<div class="field"><label for="f-${name}">${label}</label>${control}${hint && html`<small id="h-${name}">${hint}</small>`}</div>`;

export function input(
  name: string,
  options: {
    value?: string | number;
    type?: string;
    required?: boolean;
    max?: number;
    extra?: Html;
    hint?: boolean;
  } = {},
): Html {
  return html`<input id="f-${name}" name="${name}" type="${options.type ?? "text"}" value="${options.value ?? ""}"${attr("required", options.required ?? false)}${options.max !== undefined && html` maxlength="${options.max}"`}${options.hint && html` aria-describedby="h-${name}"`}${options.extra && html` ${options.extra}`}>`;
}

export const select = (
  name: string,
  options: readonly (readonly [string, string])[],
  value = "",
  extra?: Html,
): Html =>
  html`<select id="f-${name}" name="${name}"${extra && html` ${extra}`}>${options.map(([v, label]) => html`<option value="${v}"${attr("selected", v === value)}>${label}</option>`)}</select>`;

export const area = (name: string, value = "", rows = 3, extra?: Html): Html =>
  html`<textarea id="f-${name}" name="${name}" rows="${rows}"${extra && html` ${extra}`}>${value}</textarea>`;

/** A dialog that opens from a button with `data-open` and is a sheet on a phone. */
export const dialog = (id: string, title: string, body: Part): Html =>
  html`<dialog id="${id}" class="dialog" aria-labelledby="${id}-title" closedby="any"><div class="dialog-head"><h2 id="${id}-title">${title}</h2><button type="button" class="icon-button" data-close aria-label="Close">${icon("close")}</button></div>${body}</dialog>`;
