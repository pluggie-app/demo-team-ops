import { html, type Html, type Part } from "../html";
import { icon } from "../icons";
import { area, field, input, sitePage } from "../ui";
import type { Visit } from "../visit";
import { PRODUCT, ROLE, ROLE_ABOUT } from "../words";

export interface ContactTry {
  name: string;
  email: string;
  company: string;
  message: string;
  error: string;
}
type Draw = (visit: Visit, tried?: ContactTry) => string;

/** A real picture of the app, in the visitor's own light or dark. */
const shot = (name: string, alt: string, width: number, height: number, first = false): Html =>
  html`<span class="shot"><img class="for-light" src="/img/${name}-light.webp" alt="${alt}" width="${width}" height="${height}"${first ? html` fetchpriority="high"` : html` loading="lazy"`} decoding="async"><img class="for-dark" src="/img/${name}-dark.webp" alt="${alt}" width="${width}" height="${height}" loading="lazy" decoding="async"></span>`;
const desk = (name: string, alt: string, first = false): Html =>
  html`<div class="screen">${shot(name, alt, 1440, 900, first)}</div>`;
const phone = (name: string, alt: string, first = false): Html =>
  html`<div class="handset">${shot(name, alt, 780, 1560, first)}</div>`;

const demoButton = (as: "manager" | "technician", label: string, kind = "button hot big"): Html =>
  html`<form method="post" action="/demo" data-wait><input type="hidden" name="as" value="${as}"><button class="${kind}">${label}</button></form>`;

const closing = (visit: Visit, title: string, text: string): Html =>
  html`<section class="closing"><div class="wrap"><h2>${title}</h2><p>${text}</p><div class="row">${demoButton("manager", "Open the sample company")}${visit.accountsOpen ? html`<a class="button big ghost" href="/sign-up">Create an account</a>` : html`<a class="button big ghost" href="/contact">Ask us something</a>`}</div></div></section>`;

const opener = (title: string, lead: Part): Html =>
  html`<section class="opener"><div class="wrap"><h1>${title}</h1><p class="lead">${lead}</p></div></section>`;

const home: Draw = (visit) =>
  sitePage(visit, {
    title: "Job sheets for field service teams",
    description:
      "Tailboard plans the day for heating, electrical and maintenance firms: jobs, shifts, stores and sign-off, from the office to the van.",
    body: html`<section class="hero"><div class="wrap">
<div class="hero-words"><h1>The whole day on one sheet.</h1>
<p class="lead">${PRODUCT} plans the work for firms that send people out in vans. The office hands out jobs. The van shows one at a time. Nothing gets lost in between.</p>
<div class="row">${demoButton("manager", "Try it as the office")}${demoButton("technician", "Try it from the van", "button big ghost")}</div>
<p class="hero-note">No email, no card. You get a sample company of your own for up to a day.</p></div>
<div class="hero-shots">${desk("shot-today", "Today in the office: each technician's jobs laid out by the hour", true)}${phone("shot-van", "Today on a technician's phone: the next job, directions and a finish button", true)}</div>
</div></section>
<section class="copies wrap" aria-labelledby="copies"><h2 id="copies">One job, three copies, no carbon paper</h2>
<ol><li class="copy-sheet c-white"><span>Top copy</span><h3>The office raises it</h3><p>Pick the customer, the day and the person. Add the checklist they should work through.</p></li>
<li class="copy-sheet c-yellow"><span>Yellow copy</span><h3>The van works it</h3><p>Directions, access notes, steps to tick, photos of what was found. Big buttons for cold hands.</p></li>
<li class="copy-sheet c-pink"><span>Pink copy</span><h3>The office signs it off</h3><p>Finished work comes back for a second look. Approve it, or send it back with a reason.</p></li></ol></section>
<section class="split wrap"><div><h2>Move the ticket, move the job</h2><p>Every job sits in one of five piles. Drag it, or use the menu if you would rather not. A job that is held up says so in orange, and so does one that is running late.</p><p><a href="/features">See everything it does</a></p></div>${desk("shot-board", "The job board with five columns, from to do to done")}</section>
<section class="split flip wrap"><div><h2>Know what is on the shelf before you drive</h2><p>Take a part, and the count drops for everybody. Below its reorder level, it goes on the list. Ladders, meters and cameras are booked out to a name, so you know whose van to look in.</p></div>${desk("shot-stock", "The stores, with parts, counts and equipment")}</section>
<section class="roles wrap"><h2>Everybody sees their own part of the job</h2><div class="role-cards">${(["manager", "dispatcher", "technician"] as const).map((r) => html`<div><h3>${ROLE[r]}</h3><p>${ROLE_ABOUT[r]}</p></div>`)}</div><p class="quiet-text">The server checks this on every request. Hiding a button is not the lock.</p></section>
${closing(visit, "Have a poke around", "Finish a job, turn down a purchase, take the last fuse off the shelf. It is a sample; you cannot break anything.")}`,
  });

const FEATURES: readonly { id: string; title: string; text: string; points: readonly string[]; shot: () => Html }[] = [
  {
    id: "today",
    title: "Today",
    text: "Open it with your first coffee. You see who is where, what is late, and what is waiting for you.",
    points: ["Each technician's day by the hour", "Late jobs and open approvals at the top", "Low stock before it stops a job"],
    shot: () => desk("shot-today", "The office's page for today"),
  },
  {
    id: "jobs",
    title: "Jobs and calendar",
    text: "A board for the state of things, a week view for the dates. Both show the same tickets.",
    points: ["Drag to a new column or a new day", "A tray for work that has no date yet", "Find by customer, number or name"],
    shot: () => desk("shot-calendar", "A week of jobs with undated work in a tray"),
  },
  {
    id: "sheet",
    title: "The job sheet",
    text: "Everything about one visit on one page, and a log of who did what and when.",
    points: ["Checklist with progress", "Photos, made smaller before they are sent", "Notes, and a full history"],
    shot: () => desk("shot-job", "A job sheet with checklist, photos and activity"),
  },
  {
    id: "shifts",
    title: "Shifts",
    text: "Tap a box and somebody is on. Tap it again and they are not. The app refuses to book one person twice.",
    points: ["Early, midday and late", "The day sheet shades who is on shift", "Technicians see their own week"],
    shot: () => desk("shot-shifts", "The week's shifts for the whole team"),
  },
  {
    id: "approvals",
    title: "Approvals and audit trail",
    text: "Finished work, purchases and days off arrive in one list. Every decision leaves a line nobody can edit in the app.",
    points: ["Dispatchers approve purchases up to £250", "Nobody approves their own request", "The answer lands in the person's inbox"],
    shot: () => desk("shot-approvals", "Requests waiting for a decision"),
  },
];

const features: Draw = (visit) =>
  sitePage(visit, {
    title: "Features",
    share: "share-features.png",
    description: "Today's overview, job board, calendar, job sheets, shifts, stores, approvals and an audit trail.",
    body: html`${opener("What it does, part by part", "Pictures of the real thing, taken in the sample company you can open yourself.")}
<nav class="jump wrap" aria-label="On this page">${FEATURES.map((f) => html`<a href="#${f.id}">${f.title}</a>`)}</nav>
${FEATURES.map((f, i) => html`<section class="split wrap${i % 2 === 1 ? " flip" : ""}" id="${f.id}"><div><h2>${f.title}</h2><p>${f.text}</p><ul class="ticks">${f.points.map((p) => html`<li>${icon("check")}${p}</li>`)}</ul></div>${f.shot()}</section>`)}
<section class="van-band"><div class="wrap"><div><h2>And all of it in one hand</h2><p>A technician gets their own view: the job in front of them, what comes after, and buttons you can hit with a glove on. It runs in the phone's browser, so there is nothing to install.</p><p class="limits"><strong>It needs a signal.</strong> Tailboard does not work offline yet. If a change cannot be sent, it says so and puts things back.</p>${demoButton("technician", "Open it as a technician")}</div><div class="pair-shots">${phone("shot-van", "Today on a technician's phone")}${phone("shot-van-job", "A job sheet on a technician's phone")}</div></div></section>
${closing(visit, "See it with a day's work in it", "The sample company has customers, jobs, shifts and a few problems to sort out.")}`,
  });

const INDUSTRIES: readonly [string, string, readonly string[]][] = [
  ["Heating and gas", "Annual services come round whether you planned them or not. Raise them early, leave them undated, and drop them into quiet days.", ["Combustion readings as checklist steps", "A photo of the data plate on every job", "Sign-off before the job counts as done"]],
  ["Electrical", "Test sheets, access times and a van full of parts that all look alike.", ["Isolation steps nobody can miss", "Stock codes for breakers and fittings", "Test meters booked out by name"]],
  ["Plumbing and drainage", "Half the day is planned and the other half rings at nine.", ["Urgent jobs marked in orange", "See who is free this afternoon", "Before and after photos"]],
  ["Facilities and maintenance", "Many sites, many keys, many people with opinions about parking.", ["Access notes on every site", "Several sites for one customer", "A trail of who approved what"]],
  ["Fire and security", "The visit matters less than the proof that it happened.", ["A checklist per visit", "Second pair of eyes before it closes", "A dated log for each job"]],
];
const industries: Draw = (visit) =>
  sitePage(visit, {
    title: "Industries",
    share: "share-industries.png",
    description: "How heating, electrical, plumbing, facilities and fire and security firms would use Tailboard.",
    body: html`${opener("If the work happens at somebody else’s address", `${PRODUCT} is for firms of about three to thirty people who send a van. Here is how the same sheet fits different trades.`)}
<div class="trades wrap">${INDUSTRIES.map(([name, text, points]) => html`<section><h2>${name}</h2><p>${text}</p><ul class="ticks">${points.map((p) => html`<li>${icon("check")}${p}</li>`)}</ul></section>`)}
<section class="not-for"><h2>Not a fit</h2><p>${PRODUCT} does not issue gas or electrical certificates, send invoices, or track vans on a map. If you need those on day one, look elsewhere.</p></section></div>
${closing(visit, "Try it with a building services firm", "The sample company does heating, electrical, plumbing and air conditioning, so most trades will find something familiar.")}`,
  });

const PLANS: readonly [string, string, string, readonly string[], string][] = [
  ["One van", "£0", "for up to 3 people", ["Jobs, calendar and job sheets", "Checklists and photos", "Stores"], ""],
  ["Crew", "£14", "a person, each month", ["Everything in One van", "Shifts and approvals", "Dispatcher role with a spending limit", "Audit trail"], "is-pick"],
  ["Depot", "£22", "a person, each month", ["Everything in Crew", "Several depots in one company", "Help setting up your job types"], ""],
];
const pricing: Draw = (visit) =>
  sitePage(visit, {
    title: "Pricing",
    share: "share-pricing.png",
    description: "Example prices for Tailboard. Nothing is charged: it is a demonstration product.",
    body: html`${opener("Priced by the person, not the job", html`<strong class="example">Example prices</strong> ${PRODUCT} is a demonstration. Nothing here is charged, and there is no way to pay.`)}
<div class="plans wrap">${PLANS.map(([name, price, per, points, pick]) => html`<section class="plan ${pick}"><h2>${name}</h2><p class="price"><b>${price}</b><span>${per}</span></p><ul class="ticks">${points.map((p) => html`<li>${icon("check")}${p}</li>`)}</ul></section>`)}</div>
<section class="wrap asks"><h2>What you get today</h2><p>${visit.accountsOpen ? "Every account has" : "The sample company has"} all the features that exist, free, for as long as the demonstration runs. “Several depots” and set-up help are on the price list only as an example of what a larger plan could hold.</p></section>
${closing(visit, "Start with the free part", "The sample company opens in a few seconds and asks for nothing.")}`,
  });

const about: Draw = (visit) =>
  sitePage(visit, {
    title: "About",
    description: "Why Tailboard exists, who made it, and what is and is not real.",
    body: html`${opener("Named after the talk at the back of the van", "Before the work starts, a crew stands at the tailboard and goes over it: what, where, who, and what could go wrong. That talk is the product.")}
<div class="prose wrap"><h2>Why we built it</h2><p>${PRODUCT} is an example of a complete business application on <a href="https://pluggie.app" rel="noopener">Pluggie</a>, a backend platform. We wanted to show an app you could hand to a dispatcher, not a page of buttons that call an API.</p>
<h2>What is real</h2><ul><li>The app. ${visit.accountsOpen && "Accounts, "}${visit.accountsOpen ? "roles" : "Roles"}, jobs, photos, stock and approvals all work and are stored.</li><li>The separation. One company cannot read another’s data, and a test checks that on every change.</li><li>The code. It is <a href="https://github.com/pluggie-app/demo-team-ops" rel="noopener">public</a> under the MIT licence.</li></ul>
<h2>What is not</h2><ul><li>The prices. They are an example.</li><li>The sample company. Harbour &amp; Hale, its customers and its people are made up, and its phone numbers come from the range kept for drama.</li><li>The customers. We have none, so you will find no quotes or logos here.</li></ul></div>
${closing(visit, "Judge it yourself", "Ten minutes in the sample company will tell you more than this page.")}`,
  });

const ask = (id: string, question: string, answer: Part): Html =>
  html`<details id="${id}"><summary>${question}</summary><div>${answer}</div></details>`;
const help: Draw = (visit) =>
  sitePage(visit, {
    title: "Help",
    description: "Getting started, daily work, accounts and what to do when something goes wrong.",
    body: html`${opener("Help", "Short answers. If yours is missing, ask us.")}
<div class="help wrap"><section><h2>Getting started</h2>
${ask("start", "How do I set up my company?", html`<p>${visit.accountsOpen ? "Create an account and name your company." : "Company accounts are not open yet, so start in the sample company. Once they are, you name your company first."} Then add a customer, raise a job, and invite your team from the Team page. Today shows these steps until they are done.</p>`)}
${ask("invite", "How do people join?", html`<p>A manager makes an invite link on the Team page and sends it any way they like. The link carries the role, works once and runs out after a week. We send no email.</p>`)}
${ask("demo", "What happens to the sample company?", html`<p>It belongs to the browser that opened it. Nobody else can see it, and it is wiped within a day: after 24 hours, or sooner when a new visitor needs the room. You can switch between the office and the van in the bar at the top.</p>`)}
</section><section><h2>Daily work</h2>
${ask("finish", "Why does my finished job say “To sign off”?", html`<p>The office asked to check that one. It counts as done once a manager or dispatcher approves it. If it comes back, the reason is in your inbox and in the job’s log.</p>`)}
${ask("drag", "Can I move jobs without dragging?", html`<p>Yes. Every ticket on the board has a menu with the same moves, and it works from the keyboard. To change the date, open the job and choose Edit.</p>`)}
${ask("photos", "Which photos can I add?", html`<p>JPEG, PNG or WebP. Your browser makes them smaller first, so a slow signal is enough.</p>`)}
${ask("offline", "Does it work without a signal?", html`<p>No. If a change cannot be sent, the app says so and puts things back as they were.</p>`)}
</section><section><h2>${visit.accountsOpen ? "Your account" : "Access and data"}</h2>
${visit.accountsOpen && ask("password", "I have forgotten my password", html`<p>We cannot reset it yet, because this demonstration sends no email. Create a new account with another address and ask your manager for a fresh invite. If you were the only manager, <a href="/contact">write to us</a>.</p>`)}
${visit.accountsOpen && ask("change-password", "Can I change my password?", html`<p>Not yet. The sign-in service we use has no way to change one. We would rather say that than show a form that does nothing.</p>`)}
${ask("role", "Why can I not see the audit trail?", html`<p>Only managers can. ${ROLE_ABOUT.dispatcher} ${ROLE_ABOUT.technician}</p>`)}
${ask("delete", "How do I delete my data?", html`<p><a href="/contact">Write to us</a> from the address on your account, and we remove your company and everything in it. A sample company goes on its own within a day.</p>`)}
</section><section class="still"><h2>Something is broken</h2><p>If a page says the line is down, wait a moment and try again. Nothing you saved is lost. If it stays that way, <a href="/contact">tell us</a> what you were doing.</p></section></div>`,
  });

const contact: Draw = (visit, t) =>
  sitePage(visit, {
    title: "Contact",
    description: "Send a message to the people who run Tailboard.",
    body: html`<div class="door-page"><section class="door-card"><h1>Write to us</h1><p class="lead">A question, a bug, or a request to delete your data.</p>
${t && html`<p class="form-error" role="alert">${icon("alert")}<span>${t.error}</span></p>`}
<form class="form" method="post" action="/contact">${field("Your name", "name", input("name", { value: t?.name ?? "", required: true, max: 120, extra: html`autocomplete="name"` }))}
${field("Email", "email", input("email", { type: "email", value: t?.email ?? "", required: true, max: 200, extra: html`autocomplete="email" inputmode="email"` }))}
${field("Company", "company", input("company", { value: t?.company ?? "", max: 160, hint: true, extra: html`autocomplete="organization"` }), "If you have one.")}
${field("Message", "message", area("message", t?.message ?? "", 6, html`required minlength="10" maxlength="3000"`))}
<button class="button primary big">Send</button></form></section>
<aside class="door-side"><div class="hazard" aria-hidden="true"></div><h2>What happens to it</h2><p>Your message is stored for the people who run this demonstration. We use your address only to answer you. There is no automatic reply, because the app sends no email.</p><p><a href="/privacy">Privacy</a></p></aside></div>`,
  });

const UPDATED = "28 December 2026";
const privacy: Draw = (visit) =>
  sitePage(visit, {
    title: "Privacy",
    description: "What Tailboard stores, why, for how long, and how to have it removed.",
    body: html`${opener("Privacy", `Written to be read. Last changed on ${UPDATED}.`)}
<div class="prose wrap"><h2>In short</h2><p>We store what you type so that the app can show it back to you. We do not sell it, show adverts, or use trackers.</p>
<h2>What we store</h2><ul><li><strong>Your account:</strong> name, email address and a scrambled form of your password that we cannot read.</li><li><strong>Your company:</strong> jobs, customers, shifts, stock, photos, notes, and a log of who changed what.</li><li><strong>Messages</strong> you send from the contact page.</li><li><strong>Technical records:</strong> your IP address is used to limit how often a form can be sent. Our hosts may keep short-lived logs of requests.</li></ul>
<h2>Who holds it</h2><ul><li><strong>Pluggie</strong> stores the data and runs sign-in.</li><li><strong>Cloudflare</strong> delivers the pages.</li></ul><p>Nobody else receives it. Managers in your company can see what you do in the app; that is what the audit trail is for.</p>
<h2>How long</h2><p>A sample company is wiped within a day of being opened. A real one stays until you ask us to delete it, or until the demonstration ends.</p>
<h2>Cookies</h2><p>We set only cookies the app needs, so there is no banner to click away:</p><ul><li>one that keeps you signed in,</li><li>one that holds the key to your sample company,</li><li>one that remembers light or dark,</li><li>one that carries a short message to the next page.</li></ul>
<h2>Your rights</h2><p>You can ask for a copy of your data, a correction, or its removal. <a href="/contact">Write to us</a> from the address on your account. You can also complain to the data protection authority where you live.</p>
<h2>Please do not</h2><p>This is a demonstration. Do not put in health details, bank details, or real door codes.</p></div>`,
  });

const terms: Draw = (visit) =>
  sitePage(visit, {
    title: "Terms",
    description: "The rules for using Tailboard, a demonstration product.",
    body: html`${opener("Terms", `The rules, in plain words. Last changed on ${UPDATED}.`)}
<div class="prose wrap"><h2>What this is</h2><p>${PRODUCT} is a free demonstration of an application built on Pluggie. It is run by the Pluggie team.</p>
<h2>What you can expect</h2><p>We try to keep it running and your data safe, but we promise neither. It may change, pause or end. Do not run a real business on it, and keep your own copy of anything that matters.</p>
<h2>What we expect</h2><ul><li>You are 16 or older.</li><li>You keep your password to yourself.</li><li>You put in only what you have a right to share.</li><li>You do not try to reach other people’s data, overload the service, or use it for anything unlawful.</li></ul><p>We may close an account that breaks these rules.</p>
<h2>Your content</h2><p>It stays yours. You let us store it and show it to your team, and nothing more.</p>
<h2>Money</h2><p>There is none involved. The prices on this site are an example, and no payment can be made.</p>
<h2>If something goes wrong</h2><p>The app is offered as it is. As far as the law allows, we are not liable for losses from using it. Nothing here limits rights that the law gives you and that cannot be given up.</p>
<h2>Questions</h2><p><a href="/contact">Write to us.</a></p></div>`,
  });

const SERVICES: readonly [string, string, string][] = [
  ["Content", "Holds every job, shift, part and log line in private collections. A state machine there refuses moves that make no sense, such as reopening a job nobody finished.", "Jobs, shifts, stores, approvals, audit trail"],
  ["Functions", "Runs the app’s rules next to the data: who you are, which company you are in, and what your role may do.", "Every request"],
  ["Auth", "Creates accounts, checks passwords and issues short-lived sessions.", "Sign up, sign in"],
  ["Notify", "Delivers the messages in each person’s inbox. Email is switched off.", "Inbox"],
  ["Media", "Stores job photos and hands out links that expire.", "Photos on a job sheet"],
  ["Jobs", "Runs once an hour to clear away sample companies older than a day.", "The demo"],
];
const built: Draw = (visit) =>
  sitePage(visit, {
    title: "Built on Pluggie",
    description: "Which Pluggie services run Tailboard and what each of them does.",
    body: html`${opener("Built on Pluggie", html`${PRODUCT} has no server of its own. <a href="https://pluggie.app" rel="noopener">Pluggie</a> is the backend, and one small Cloudflare Worker draws the pages.`)}
<div class="wrap"><div class="services">${SERVICES.map(([name, what, where]) => html`<section><h2>${name}</h2><p>${what}${name === "Auth" && !visit.accountsOpen && " Built and tested, but switched off for now."}</p><p class="where">${where}</p></section>`)}</div>
<div class="prose"><h2>The path of a request</h2><ol class="path"><li>Your browser asks the Worker for a page. It holds a cookie that scripts cannot read, and no Pluggie key.</li><li>The Worker calls one function on Pluggie with your session.</li><li>The function checks the session, finds your company and role, and only then reads or writes.</li><li>The Worker turns the answer into a page.</li></ol><p>The <a href="https://github.com/pluggie-app/demo-team-ops" rel="noopener">source code</a> is public, with a list of the gaps we ran into.</p></div></div>
${closing(visit, "Look at it from the other side", "Open the sample company and see what those services add up to.")}`,
  });

export const SITE_PAGES: Readonly<Record<string, Draw>> = {
  "/": home,
  "/features": features,
  "/industries": industries,
  "/pricing": pricing,
  "/about": about,
  "/help": help,
  "/contact": contact,
  "/privacy": privacy,
  "/terms": terms,
  "/built-on-pluggie": built,
};

export const notFound = (visit: Visit): string =>
  sitePage(visit, {
    title: "Page not found",
    body: html`<section class="lost wrap"><p class="lost-number number">Job no. 404</p><h1>Nobody home at this address</h1><p class="lead">We knocked. The page has moved, or the link has a typo in it.</p><p class="row"><a class="button primary big" href="/">Home page</a><a class="button big" href="/help">Help</a><a class="button big" href="/demo">Try the demo</a></p></section>`,
  });
