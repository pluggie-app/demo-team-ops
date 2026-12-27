import { KIT_STATES, SLOTS, SLOT_HOURS } from "../../../core/model";
import { ROLES, can } from "../../../core/roles";
import { addDays, mondayOf } from "../../../core/time";
import type { Good } from "../backend";
import { attr, html, type Html } from "../html";
import { icon } from "../icons";
import { appPage, area, empty, face, field, input, postButton } from "../ui";
import type { Visit } from "../visit";
import { KIT, REQUEST, ROLE, ROLE_ABOUT, SLOT, dayMonth, dayOfMonth, deed, firstName, longDay, plural, pounds, shortDay, stamp, weekday } from "../words";
import { viewerOf } from "./jobs";
import { decision, declineDialog } from "./today";

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

const formFoot = (save: string, cancel: string): Html =>
  html`<p class="form-error" data-error hidden></p><div class="form-foot"><button class="button primary">${save}</button><a class="button" href="${cancel}">Cancel</a></div>`;

/* Customers */

export async function customers(visit: Visit): Promise<string> {
  const { sites } = await visit.call("sites.list", {});
  return appPage(visit, viewerOf(visit), {
    title: "Customers",
    action: { href: "/app/customers/new", label: "New customer" },
    body:
      sites.length === 0
        ? empty("No customers yet", "Add the places you work at, with who to ask for and how to get in.", html`<a class="button primary" href="/app/customers/new">Add the first one</a>`)
        : html`<ul class="cards">${sites.map(
            (s) => html`<li class="card"><p class="card-top"><b>${s.client}</b><a class="icon-button push" href="/app/customers/${s.id}" aria-label="Change ${s.client}">${icon("edit")}</a></p><p>${s.name}</p><p class="quiet-text">${s.address}</p>
${s.contact && html`<p>${s.contact}${s.phone && html` <a class="link" href="tel:${s.phone.replace(/\s/g, "")}">${icon("phone")} ${s.phone}</a>`}</p>`}
${s.access_notes && html`<p class="key-note">${icon("key")}<span>${s.access_notes}</span></p>`}
<p class="card-foot"><span>${s.open > 0 ? `${plural(s.open, "open job")}` : "No open jobs"}, ${s.total} in all</span><a class="link" href="/app/jobs/new?site=${s.id}">${icon("plus")} Job here</a></p></li>`,
          )}</ul>`,
  });
}

export async function customer(visit: Visit, id: string | null): Promise<string> {
  const { sites } = await visit.call("sites.list", {});
  const s = sites.find((x) => x.id === id);
  if (id !== null && !s) return customers(visit);
  return appPage(visit, viewerOf(visit), {
    title: s ? `Change ${s.client}` : "New customer",
    back: { href: "/app/customers", label: "Customers" },
    body: html`<form class="form sheet" method="post" action="/app/do/sites.save" data-live><input type="hidden" name="id" value="${id ?? ""}">
<fieldset><legend>Who and where</legend>${field("Customer", "client", input("client", { value: s?.client ?? "", required: true, max: 200 }))}${field("Site", "name", input("name", { value: s?.name ?? "", required: true, max: 200, hint: true }), "The building or unit, such as “Block B plant room”.")}${field("Address", "address", area("address", s?.address ?? "", 2))}</fieldset>
<fieldset><legend>Getting in</legend><div class="pair">${field("Ask for", "contact", input("contact", { value: s?.contact ?? "" }))}${field("Phone", "phone", input("phone", { type: "tel", value: s?.phone ?? "" }))}</div>${field("Access notes", "access_notes", area("access_notes", s?.access_notes ?? "", 3), "Keys, parking, alarms. Do not write door codes here.")}</fieldset>
${formFoot(s ? "Save changes" : "Add customer", "/app/customers")}</form>`,
  });
}

/* Shifts */

export async function shifts(visit: Visit): Promise<string> {
  const asked = visit.url.searchParams.get("week");
  const w = await visit.call("shifts.week", { week: asked && DAY_SHAPE.test(asked) ? asked : null });
  const cell = (person: string, name: string, day: string): Html =>
    html`<td${day === w.today && html` class="is-today"`}><div class="slots">${SLOTS.map((slot) => {
      const held = w.shifts.find((s) => s.member === person && s.day === day && s.slot === slot);
      const label = `${SLOT[slot]}, ${longDay(day)}, ${name}`;
      return html`<form method="post" action="/app/do/${held ? "shifts.cancel" : "shifts.book"}" data-live data-optimistic="slot">${
        held
          ? html`<input type="hidden" name="id" value="${held.id}">`
          : html`<input type="hidden" name="member" value="${person}"><input type="hidden" name="day" value="${day}"><input type="hidden" name="slot" value="${slot}">`
      }<button class="slot${held ? " is-on" : ""}" aria-pressed="${held ? "true" : "false"}" aria-label="${label}">${SLOT[slot]}</button></form>`;
    })}</div></td>`;
  return appPage(visit, viewerOf(visit), {
    title: w.may_plan ? "Shifts" : "My shifts",
    sub: `${dayMonth(w.from)} to ${dayMonth(addDays(w.from, 6))}`,
    body: html`<div class="week-bar"><a class="icon-button" href="/app/shifts?week=${addDays(w.from, -7)}" aria-label="The week before">${icon("left")}</a><a class="button" href="/app/shifts"${w.from === mondayOf(w.today) && html` aria-current="date"`}>This week</a><a class="icon-button" href="/app/shifts?week=${addDays(w.from, 7)}" aria-label="The week after">${icon("right")}</a><p class="hint">${SLOTS.map((s) => `${SLOT[s]} ${SLOT_HOURS[s]}`).join(" · ")}</p></div>
${
  w.people.length === 0
    ? empty("No technicians yet", "Invite your technicians and plan their week here.", html`<a class="button primary" href="/app/team">Open the team</a>`)
    : !w.may_plan
      ? html`<ol class="own-week panel">${w.days.map((day) => {
          const held = SLOTS.filter((slot) => w.shifts.some((s) => s.day === day && s.slot === slot));
          return html`<li${day === w.today && html` class="is-today"`}><h2>${weekday(day)} <b>${dayOfMonth(day)}</b></h2>${
            held.length === 0
              ? html`<p class="hint">Day off</p>`
              : html`<ul>${held.map((slot) => html`<li><b>${SLOT[slot]}</b> ${SLOT_HOURS[slot]}</li>`)}</ul>`
          }</li>`;
        })}</ol>`
      : html`<div class="table-box" tabindex="0" role="group" aria-label="The week’s shifts"><table class="rota"><thead><tr><th scope="col">Technician</th>${w.days.map((d) => html`<th scope="col"${d === w.today && html` class="is-today"`}>${weekday(d)} <b>${dayOfMonth(d)}</b></th>`)}</tr></thead><tbody>${w.people.map((p) => html`<tr><th scope="row"><span class="who">${face(p.name)}<span>${p.name}<small>${p.skills}</small></span></span></th>${w.days.map((d) => cell(p.id, p.name, d))}</tr>`)}</tbody></table></div>`
}`,
  });
}

/* Stores */

type Stores = Good<"stock.list">["result"];

const adjust = (id: string, by: number, name: string, disabled = false): Html =>
  postButton("/app/do/stock.adjust", { id, by: String(by) }, icon(by > 0 ? "plus" : "minus"), {
    kind: "icon-button",
    optimistic: "count",
    name: `${by > 0 ? "Put one back" : "Take one"}: ${name}`,
    disabled,
  });

function kitMoves(k: Stores["kit"][number], desk: boolean): Html[] {
  const to = (state: (typeof KIT_STATES)[number], label: string) =>
    postButton("/app/do/kit.move", { id: k.id, state }, label, { kind: "button small", optimistic: "busy" });
  if (k.state === "available") return [to("checked_out", "Take it out"), ...(desk ? [to("in_repair", "Send for repair")] : [])];
  if (k.state === "checked_out") return desk || k.mine ? [to("available", "Bring it back"), to("in_repair", "It is faulty")] : [];
  return desk ? [to("available", "Back from repair")] : [];
}

export async function stock(visit: Visit): Promise<string> {
  const s = await visit.call("stock.list", {});
  return appPage(visit, viewerOf(visit), {
    title: "Stores",
    ...(s.may_edit ? { action: { href: "/app/stock/new", label: "Add an item" } } : {}),
    body: html`<section class="panel" aria-labelledby="h-parts"><h2 id="h-parts">Parts <span class="tally">${s.stock.length}</span></h2>${
      s.stock.length === 0
        ? empty("Empty shelves", "Add the parts you keep, and the count at which to order more.")
        : html`<label class="search"><span class="sr">Find a part</span><input id="f-find" type="search" placeholder="Find a part or a shelf" data-find-box autocomplete="off"></label><ul class="rows parts">${s.stock.map(
            (i) => html`<li data-row class="${i.low ? "is-low" : ""}" data-find="${`${i.sku} ${i.name} ${i.location}`.toLowerCase()}"><div><p><b>${i.name}</b></p><small><span class="number">${i.sku}</span> ${i.location}</small></div><p class="low-note">${i.low && `Order more (at ${i.reorder_level})`}</p><div class="counter">${adjust(i.id, -1, i.name, i.quantity === 0)}<output data-count>${i.quantity}</output>${adjust(i.id, 1, i.name)}</div></li>`,
          )}</ul><p class="no-match" data-no-match hidden>No part matches that.</p>`
    }</section>
<section class="panel" aria-labelledby="h-kit"><h2 id="h-kit">Equipment <span class="tally">${s.kit.length}</span></h2>${
      s.kit.length === 0
        ? empty("No equipment yet", "Tag your testers, ladders and drills, and see who has what.")
        : html`<ul class="cards kit">${s.kit.map(
            (k) => html`<li class="card k-${k.state}"><p class="card-top"><span class="number">${k.tag}</span><span class="chip">${KIT[k.state]}</span></p><p><b>${k.name}</b></p><p class="quiet-text">${k.state === "checked_out" ? `With ${k.mine ? "you" : k.holder_name || "somebody"}` : k.service_due ? html`<span class="${k.service_late ? "late" : ""}">Service ${k.service_late ? "was " : ""}due ${shortDay(k.service_due)}</span>` : "No service date"}</p><div class="card-moves">${kitMoves(k, s.may_edit)}</div></li>`,
          )}</ul>`
    }</section>`,
  });
}

export async function newItem(visit: Visit): Promise<string> {
  // Read for the person's name and role; the page itself needs no data.
  await visit.call("stock.list", {});
  const number = (value: number) => ({ type: "number", value, required: true, extra: html`min="0" step="1" inputmode="numeric"` });
  return appPage(visit, viewerOf(visit), {
    title: "Add to the stores",
    back: { href: "/app/stock", label: "Stores" },
    body: html`<div class="two-forms"><form class="form sheet" method="post" action="/app/do/stock.add" data-live><fieldset><legend>A part</legend>${field("Name", "name", input("name", { required: true, max: 200 }))}<div class="pair">${field("Part code", "sku", input("sku", { required: true, max: 40 }))}${field("Shelf or van", "location", input("location", { max: 200 }))}</div><div class="pair">${field("How many now", "quantity", input("quantity", number(0)))}${field("Order more at", "reorder_level", input("reorder_level", number(2)))}</div></fieldset>${formFoot("Add part", "/app/stock")}</form>
<form class="form sheet" method="post" action="/app/do/kit.add" data-live><fieldset><legend>A piece of equipment</legend><div class="field"><label for="k-name">Name</label><input id="k-name" name="name" required maxlength="200"></div><div class="pair"><div class="field"><label for="k-tag">Tag</label><input id="k-tag" name="tag" required maxlength="40"></div><div class="field"><label for="k-due">Next service</label><input id="k-due" type="date" name="service_due"></div></div></fieldset>${formFoot("Add equipment", "/app/stock")}</form></div>`,
  });
}

/* Approvals */

export async function approvals(visit: Visit): Promise<string> {
  const { requests } = await visit.call("requests.list", {});
  const viewer = viewerOf(visit);
  const signs = can(viewer.role, "requests.decide");
  const open = requests.filter((r) => r.state === "pending");
  const past = requests.filter((r) => r.state !== "pending");
  const line = (r: (typeof requests)[number]): Html =>
    html`<li data-row class="r-${r.state}"><span class="kind k-${r.kind}">${REQUEST[r.kind]}</span><div><p><b>${r.job ? html`<a href="/app/jobs/${r.job}">${r.summary}</a>` : r.summary}</b>${r.amount > 0 && html` <span class="number">${pounds(r.amount)}</span>`}</p><small>${r.own ? "You" : r.who}, ${stamp(r.at)}</small>${r.state !== "pending" && html`<p class="verdict v-${r.state}">${r.state === "approved" ? "Approved" : "Turned down"} by ${r.decided_by || "somebody who left"}${r.note && html`: “${r.note}”`}</p>`}</div>${
      r.may_decide ? decision(r) : r.state === "pending" && html`<p class="quiet-text">${signs ? "Needs a manager" : "Waiting"}</p>`
    }</li>`;
  return appPage(visit, viewer, {
    title: signs ? "Approvals" : "My requests",
    action: { href: "/app/approvals/new", label: "New request" },
    body: html`<section class="panel" aria-labelledby="h-open"><h2 id="h-open">Waiting <span class="tally">${open.length}</span></h2>${open.length === 0 ? empty("All clear", signs ? "Finished work, purchases and time off land here to be signed." : "Ask for parts or time off and follow the answer here.") : html`<ul class="rows requests">${open.map(line)}</ul>`}</section>
${past.length > 0 && html`<section class="panel" aria-labelledby="h-past"><h2 id="h-past">Decided</h2><ul class="rows requests">${past.map(line)}</ul></section>`}${signs && declineDialog()}`,
  });
}

export async function newRequest(visit: Visit): Promise<string> {
  await visit.call("requests.list", {});
  return appPage(visit, viewerOf(visit), {
    title: "New request",
    back: { href: "/app/approvals", label: "Requests" },
    body: html`<form class="form sheet" method="post" action="/app/do/requests.make" data-live><fieldset class="choices"><legend>What do you need?</legend><label class="choice"><input type="radio" name="kind" value="purchase" checked><span><b>Something bought</b><small>Parts, tools or hire. Up to £250 a dispatcher can approve; above that, a manager.</small></span></label><label class="choice"><input type="radio" name="kind" value="time_off"><span><b>Time off</b><small>Say which days in the line below.</small></span></label></fieldset>
${field("In one line", "summary", input("summary", { required: true, max: 200, extra: html`autocomplete="off"` }))}
<div class="only-purchase">${field("Cost in pounds", "amount", input("amount", { type: "number", value: "", extra: html`min="0" step="0.01" inputmode="decimal"` }))}</div>${formFoot("Send it", "/app/approvals")}</form>`,
  });
}

/* Inbox and audit trail */

export async function inbox(visit: Visit): Promise<string> {
  const box = await visit.call("inbox.list", {});
  return appPage(visit, viewerOf(visit), {
    title: "Inbox",
    body: html`${box.unread > 0 && html`<div class="week-bar">${postButton("/app/do/inbox.read", {}, html`${icon("check")}<span>Mark all as read</span>`, { kind: "button", optimistic: "read" })}</div>`}${
      box.items.length === 0
        ? empty("Nothing in your inbox", "New jobs, shifts and answers to your requests land here.")
        : html`<ul class="panel rows mail">${box.items.map(
            (m) => html`<li class="${m.read ? "" : "is-new"}"><div><p><b>${m.link ? html`<a href="${m.link}"${!m.read && html` data-read="${m.id}"`}>${m.title}</a>` : m.title}</b>${!m.read && html`<span class="sr"> (new)</span>`}</p><p>${m.body}</p><small>${stamp(m.at)}</small></div></li>`,
          )}</ul>`
    }`,
  });
}

const subjectLink = (subject: string): string | null =>
  subject.startsWith("job:") ? `/app/jobs/${subject.slice(4)}` : null;

export async function audit(visit: Visit): Promise<string> {
  const q = visit.url.searchParams;
  const page = Math.min(1000, Math.max(0, Math.trunc(Number(q.get("page"))) || 0));
  const who = q.get("who") ?? "";
  const a = await visit.call("audit.list", { page, actor: who });
  const to = (n: number): string => `/app/audit?page=${n}${who && `&who=${encodeURIComponent(who)}`}`;
  return appPage(visit, viewerOf(visit), {
    title: "Audit trail",
    sub: "Every change, who made it and when. Nobody can edit it here.",
    body: html`<form class="filters" method="get" action="/app/audit"><label><span class="sr">Person</span><select name="who" data-auto><option value="">Everybody</option>${a.people.map((p) => html`<option value="${p.id}"${attr("selected", p.id === who)}>${p.name}</option>`)}</select></label><noscript><button class="button">Show</button></noscript></form>
${
  a.rows.length === 0
    ? empty("Nothing here", "Changes show up as people make them.")
    : html`<table class="audit"><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">On</th></tr></thead><tbody>${a.rows.map((r) => {
        const d = deed(r.action, r.detail);
        const href = subjectLink(r.subject);
        return html`<tr><td data-label="When"><time datetime="${r.at ?? ""}">${stamp(r.at)}</time></td><td data-label="Who"><span class="who">${face(r.who)}${firstName(r.who)}</span></td><td data-label="What">${d.said}${d.quote && html`<small>${d.quote}</small>`}</td><td data-label="On">${href ? html`<a href="${href}">${r.label}</a>` : r.label}</td></tr>`;
      })}</tbody></table>`
}
<p class="pages">${page > 0 && html`<a class="button" href="${to(page - 1)}">${icon("left")}<span>Newer</span></a>`}${a.more && html`<a class="button" href="${to(page + 1)}"><span>Older</span>${icon("right")}</a>`}</p>`,
  });
}

/* Team and account */

export async function team(visit: Visit, link?: string): Promise<string> {
  const t = await visit.call("team.list", {});
  const viewer = viewerOf(visit);
  const roleOptions = ROLES.map((r) => [r, ROLE[r]] as const);
  return appPage(visit, viewer, {
    title: "Team",
    sub: t.may_edit ? "Who works here and what each of them may do." : undefined,
    body: html`${
      link &&
      html`<section class="panel invite-link"><h2>The invite is ready</h2><p>Send this link to one person. It works once, for seven days, and we cannot show it again.</p><div class="copy"><input readonly value="${link}" aria-label="Invite link" data-copy-source><button type="button" class="button primary" data-copy>${icon("link")}<span>Copy</span></button></div></section>`
    }
<ul class="panel rows people">${t.members.map(
      (m) => html`<li class="${m.active ? "" : "is-off"}">${face(m.name)}<div><p><b>${m.name}</b>${m.me && html` <span class="you">you</span>`}</p><small>${[m.skills, m.phone].filter(Boolean).join(" · ") || ROLE[m.role]}</small></div>${
        t.may_edit && !m.me
          ? html`<form class="member-form" method="post" action="/app/do/team.change" data-live data-optimistic="busy"><input type="hidden" name="id" value="${m.id}"><input type="hidden" name="active" value="${m.active ? "on" : ""}"><label><span class="sr">Role of ${m.name}</span>${html`<select name="role" data-auto>${roleOptions.map(([v, l]) => html`<option value="${v}"${attr("selected", v === m.role)}>${l}</option>`)}</select>`}</label><noscript><button class="button small">Save</button></noscript></form>${postButton("/app/do/team.change", { id: m.id, role: m.role, active: m.active ? "" : "on" }, m.active ? "Switch off" : "Switch on", { kind: "button small", optimistic: "busy" })}`
          : html`<span class="chip">${m.active ? ROLE[m.role] : "Switched off"}</span>`
      }</li>`,
    )}</ul>
${
  t.may_edit &&
  html`<section class="panel" aria-labelledby="h-invite"><h2 id="h-invite">Invite somebody</h2>${
    t.may_invite
      ? html`<form class="form" method="post" action="/app/team"><fieldset class="choices"><legend class="sr">Their role</legend>${ROLES.toReversed().map((r, i) => html`<label class="choice"><input type="radio" name="role" value="${r}"${attr("checked", i === 0)}><span><b>${ROLE[r]}</b><small>${ROLE_ABOUT[r]}</small></span></label>`)}</fieldset><button class="button primary">Make an invite link</button></form>`
      : html`<p class="quiet-text">Invites are switched off in the sample company. ${visit.accountsOpen && html`<a href="/sign-up">Start your own</a> to bring your team in.`}</p>`
  }${t.invites.length > 0 && html`<h3>Not used yet</h3><ul class="rows">${t.invites.map((i) => html`<li data-row><div><p><b>${ROLE[i.role]}</b></p><small>Runs out ${stamp(i.expires_at)}</small></div>${postButton("/app/do/invites.revoke", { id: i.id }, "Cancel it", { kind: "button small", optimistic: "gone" })}</li>`)}</ul>`}</section>
<section class="panel" aria-labelledby="h-company"><h2 id="h-company">Company</h2><form class="form" method="post" action="/app/do/workspace.rename" data-live>${field("Name on the sheets", "name", input("name", { value: viewer.company, required: true, max: 200 }))}<p class="form-error" data-error hidden></p><button class="button">Save the name</button></form></section>`
}`,
  });
}

export async function account(visit: Visit): Promise<string> {
  await visit.call("team.list", {});
  const v = viewerOf(visit);
  const theme = (value: string, label: string) =>
    html`<button name="theme" value="${value}"${visit.theme === value ? html` aria-pressed="true"` : html` aria-pressed="false"`}>${label}</button>`;
  return appPage(visit, v, {
    title: "Account",
    body: html`<div class="account"><form class="form sheet" method="post" action="/app/do/account.update" data-live><fieldset><legend>You</legend>${field("Name", "name", input("name", { value: v.name, required: true, max: 200, extra: html`autocomplete="name"` }))}${field("Phone", "phone", input("phone", { type: "tel", value: v.phone, extra: html`autocomplete="tel"` }))}${field("Skills and tickets", "skills", input("skills", { value: v.skills, hint: true }), "What the office should know when it hands out work.")}</fieldset><p class="form-error" data-error hidden></p><button class="button primary">Save</button></form>
<section class="panel"><h2>Look</h2><form method="post" action="/theme" class="switch" data-theme-form><input type="hidden" name="back" value="/app/account">${theme("system", "Match my device")}${theme("light", "Light")}${theme("dark", "Dark")}</form></section>
<section class="panel"><h2>Role</h2><p><b>${ROLE[v.role]}</b> at ${v.company}</p><p class="quiet-text">${ROLE_ABOUT[v.role]}</p></section>
<section class="panel"><h2>Signing in</h2>${
      v.demo
        ? html`<p class="quiet-text">You are in a sample company, so there is no email or password. It is wiped within a day of being made.</p><form method="post" action="/demo/leave"><button class="button">${icon("leave")}<span>Leave the sample</span></button></form>`
        : html`<p>${v.email}</p><p class="quiet-text">Changing a password is not possible yet: the sign-in service has no such step. <a href="/help#password">What to do instead</a></p><form method="post" action="/sign-out"><button class="button">${icon("leave")}<span>Sign out</span></button></form>`
    }</section></div>`,
  });
}
