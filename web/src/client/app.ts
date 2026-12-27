/** The browser side. Every page and form also works without it; this makes them answer at once. */

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T | null =>
  root.querySelector<T>(selector);
const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] => [
  ...root.querySelectorAll<T>(selector),
];
const main = (): HTMLElement => {
  const el = $("#main");
  if (!el) throw new Error("the page has no main part");
  return el;
};

/* Toasts */

const TOAST_MS = 5000;
function toast(text: string, bad = false): void {
  if (!text) return;
  const el = document.createElement("p");
  el.className = bad ? "toast toast-bad" : "toast";
  el.textContent = text;
  $("#toasts")?.append(el);
  retire(el);
}
function retire(el: Element): void {
  setTimeout(() => el.remove(), TOAST_MS);
}
$$("[data-toast]").forEach(retire);

/* Moving between pages */

const inApp = document.documentElement.classList.contains("app");
const isPage = (url: URL): boolean => url.origin === location.origin && /^\/app(\/|$)/.test(url.pathname);
let turn = 0;
let warmed: { href: string; page: Promise<string>; at: number } | null = null;

async function fetchPage(href: string): Promise<string> {
  const response = await fetch(href, { headers: { accept: "text/html" } });
  const to = new URL(response.url);
  if (response.redirected && !isPage(to)) {
    location.assign(response.url);
    return new Promise(() => {});
  }
  return response.text();
}

function warm(href: string): void {
  if (warmed?.href === href && Date.now() - warmed.at < 5000) return;
  const page = fetchPage(href);
  page.catch(() => {});
  warmed = { href, page, at: Date.now() };
}

const SCROLLERS = ".board, .table-box, .sheet-scroll, .tray-row, .week";

function show(text: string, keep: { submitted?: HTMLFormElement } | null): void {
  const next = new DOMParser().parseFromString(text, "text/html");
  const fresh = $("#main", next);
  if (!fresh) throw new Error("the answer was not a page");
  const old = main();
  const lone = !$(".frame", next) || !$(".frame");
  if (lone) {
    document.body.replaceWith(next.body);
    document.title = next.title;
    draw();
    return;
  }
  const scrolls = keep ? $$(SCROLLERS, old).map((el) => el.scrollLeft) : [];
  const typed = keep
    ? $$<HTMLInputElement | HTMLTextAreaElement>("input[id], textarea[id]", old).filter(
        (el) => el.type !== "file" && el.type !== "hidden" && el.value !== el.defaultValue && el.form !== keep.submitted,
      )
    : [];
  const spots = () => $$("a[href], button, input:not([type=hidden]), select, textarea", main());
  const spot = keep && document.activeElement ? spots().indexOf(document.activeElement as HTMLElement) : -1;
  old.replaceWith(document.adoptNode(fresh));
  document.title = next.title;
  for (const part of ["[data-nav]", ".demo-bar", ".side .company", ".side .me"]) {
    const now = $$(part);
    $$(part, next).forEach((el, i) => {
      const was = now[i];
      if (was) was.innerHTML = el.innerHTML;
    });
  }
  if (keep) {
    $$(SCROLLERS, main()).forEach((el, i) => el.scrollTo({ left: scrolls[i] ?? 0, behavior: "instant" }));
    for (const el of typed) {
      const now = $<HTMLInputElement>(`#${CSS.escape(el.id)}`, main());
      if (now) now.value = el.value;
    }
    if (spot >= 0) spots()[spot]?.focus({ preventScroll: true });
  }
  draw();
}

function markPlace(path: string): void {
  for (const a of $$<HTMLAnchorElement>("[data-nav] a")) {
    const place = new URL(a.href).pathname;
    const here = place === "/app" ? path === "/app" : path === place || path.startsWith(`${place}/`);
    if (here) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}

function lineDown(href: string): void {
  const el = main();
  el.removeAttribute("aria-busy");
  el.replaceChildren();
  const box = document.createElement("div");
  box.className = "empty";
  const title = document.createElement("h2");
  title.textContent = "No signal";
  const line = document.createElement("p");
  line.textContent = "This page could not be reached. Check your connection.";
  const again = document.createElement("button");
  again.className = "button primary";
  again.textContent = "Try again";
  again.addEventListener("click", () => void go(href, false));
  box.append(title, line, again);
  el.append(box);
}

/** The busy page: a full load is refreshed by its own header, a page put in by us is not. */
function askAgain(mine: number): void {
  const seconds = Number(main().dataset.waitFor);
  if (seconds > 0)
    setTimeout(() => {
      if (mine === turn) void go(location.href, false);
    }, seconds * 1000);
}

async function go(href: string, push = true): Promise<void> {
  const mine = ++turn;
  const url = new URL(href, location.href);
  for (const el of $$("[popover]")) if (el.matches(":popover-open")) el.hidePopover();
  if (push) history.pushState(null, "", url);
  markPlace(url.pathname);
  main().setAttribute("aria-busy", "true");
  scrollTo({ top: 0, behavior: "instant" });
  const page = warmed?.href === url.href && Date.now() - warmed.at < 5000 ? warmed.page : fetchPage(url.href);
  warmed = null;
  try {
    const text = await page;
    if (mine !== turn) return;
    show(text, null);
    askAgain(mine);
    main().focus({ preventScroll: true });
  } catch {
    if (mine === turn) lineDown(url.href);
  }
}

async function refresh(submitted?: HTMLFormElement): Promise<void> {
  const mine = ++turn;
  const text = await fetchPage(location.href);
  if (mine !== turn) return;
  show(text, submitted ? { submitted } : {});
  askAgain(mine);
}

const plainClick = (e: MouseEvent): boolean =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.defaultPrevented;

function pageLink(target: EventTarget | null): HTMLAnchorElement | null {
  const a = target instanceof Element ? target.closest<HTMLAnchorElement>("a[href]") : null;
  return a && !a.target && inApp && isPage(new URL(a.href)) ? a : null;
}

document.addEventListener("pointerdown", (e) => {
  const a = pageLink(e.target);
  if (a && e.button === 0) warm(a.href);
});
addEventListener("popstate", () => {
  if (inApp && isPage(new URL(location.href))) void go(location.href, false);
});

/* Forms that answer at once */

type Undo = () => void;
const nothing: Undo = () => {};
const count = (el: Element | null, by: number): void => {
  if (el) el.textContent = String(Number(el.textContent) + by);
};

function rowOf(form: HTMLFormElement): HTMLElement | null {
  const inside = form.closest<HTMLElement>("[data-row]");
  if (inside) return inside;
  const id = form.elements.namedItem("id");
  if (!(id instanceof HTMLInputElement)) return null;
  return $$<HTMLInputElement>("[data-row] input[name=id]").find((i) => i.value === id.value)?.closest("[data-row]") ?? null;
}

function placeTicket(ticket: HTMLElement, into: Element): Undo {
  const from = ticket.parentElement;
  const after = ticket.nextSibling;
  if (!from || from === into) return nothing;
  const tally = (el: Element | null, by: number) => count(el?.closest("[data-column]")?.querySelector("[data-tally]") ?? null, by);
  into.prepend(ticket);
  tally(from, -1);
  tally(into, 1);
  ticket.classList.add("just-moved");
  return () => {
    from.insertBefore(ticket, after);
    tally(from, 1);
    tally(into, -1);
  };
}

const OPTIMISTIC: Record<string, (form: HTMLFormElement) => Undo> = {
  check(form) {
    const box = $("[role=checkbox]", form);
    const on = box?.getAttribute("aria-checked") !== "true";
    const set = (value: boolean): void => {
      box?.setAttribute("aria-checked", String(value));
      const progress = $<HTMLProgressElement>("progress", form.closest("section") ?? document);
      if (progress) progress.value += value ? 1 : -1;
      const tally = $("[data-progress]");
      if (progress && tally) tally.textContent = `${progress.value}/${progress.max}`;
    };
    set(on);
    return () => set(!on);
  },
  gone(form) {
    const row = rowOf(form);
    row?.classList.add("is-going");
    return () => row?.classList.remove("is-going");
  },
  count(form) {
    const by = Number(new FormData(form).get("by"));
    const out = $("[data-count]", form.closest("[data-row]") ?? document);
    if (Number(out?.textContent) + by < 0) return nothing;
    count(out, by);
    return () => count(out, -by);
  },
  slot(form) {
    const button = $("button", form);
    const flip = (): void => {
      const on = button?.classList.toggle("is-on") ?? false;
      button?.setAttribute("aria-pressed", String(on));
    };
    flip();
    return flip;
  },
  move(form) {
    const state = String(new FormData(form).get("state"));
    const ticket = form.closest<HTMLElement>(".ticket");
    const stack = $(`[data-column="${CSS.escape(state)}"] [data-stack]`);
    if (ticket && stack) return placeTicket(ticket, stack);
    form.closest(".job, .now-card")?.setAttribute("aria-busy", "true");
    return () => form.closest(".job, .now-card")?.removeAttribute("aria-busy");
  },
  read() {
    const fresh = $$(".mail .is-new");
    const counts = $$("[data-nav] .count");
    fresh.forEach((el) => el.classList.remove("is-new"));
    counts.forEach((el) => (el.hidden = true));
    return () => {
      fresh.forEach((el) => el.classList.add("is-new"));
      counts.forEach((el) => (el.hidden = false));
    };
  },
};

interface Reply {
  ok: boolean;
  message: string;
  to?: string;
  fields?: string[];
}
let line: Promise<void> = Promise.resolve();
let waiting = 0;

async function send(action: string, body: FormData): Promise<Reply> {
  const isFile = [...body.values()].some((v) => typeof v !== "string");
  const response = await fetch(action, {
    method: "POST",
    headers: { accept: "application/json" },
    body: isFile ? body : new URLSearchParams([...body].map(([k, v]) => [k, String(v)])),
  });
  return (await response.json()) as Reply;
}

function showErrors(form: HTMLFormElement, reply: Reply): boolean {
  const box = $("[data-error]", form);
  if (!box) return false;
  box.textContent = reply.message;
  box.hidden = false;
  const first = reply.fields?.map((f) => form.elements.namedItem(f)).find((el) => el instanceof HTMLElement);
  for (const f of reply.fields ?? []) {
    const el = form.elements.namedItem(f);
    if (el instanceof HTMLElement) el.setAttribute("aria-invalid", "true");
  }
  if (first instanceof HTMLElement) first.focus();
  else box.scrollIntoView({ block: "nearest" });
  return true;
}

/** Posts one at a time, in the order they were made, and draws the page again after the last. */
function queue(form: HTMLFormElement, body: FormData, undo: Undo, button: Element | null): void {
  waiting++;
  button?.setAttribute("aria-busy", "true");
  line = line.then(async () => {
    try {
      const reply = await send(form.action, body);
      if (!reply.ok) {
        undo();
        if (reply.to) return location.assign(reply.to);
        if (!showErrors(form, reply)) toast(reply.message, true);
        return;
      }
      toast(reply.message);
      if (reply.to) return void (await go(reply.to));
      if (form.matches(".note-form, .inline-add")) form.reset();
      if (waiting === 1) await refresh(form);
    } catch {
      undo();
      toast("No signal. That was not saved; try again.", true);
    } finally {
      waiting--;
      button?.removeAttribute("aria-busy");
    }
  });
}

const LONG_SIDE = 1600;
async function shrink(file: File): Promise<Blob> {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, LONG_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  for (const quality of [0.82, 0.65, 0.45]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
    if (blob && blob.size < 850_000) return blob;
  }
  throw new Error("still too large");
}

async function sendPhoto(form: HTMLFormElement, file: File): Promise<void> {
  let small: Blob;
  try {
    small = await shrink(file);
  } catch {
    toast("That picture could not be read. Try a JPEG or PNG.", true);
    return;
  }
  const tile = document.createElement("div");
  tile.className = "photo is-sending";
  const img = document.createElement("img");
  img.src = URL.createObjectURL(small);
  img.alt = "";
  const label = document.createElement("span");
  label.textContent = "Sending";
  tile.append(img, label);
  form.before(tile);
  const body = new FormData();
  body.set("id", String(new FormData(form).get("id")));
  body.set("name", file.name.replace(/\.\w+$/, "").slice(0, 120) || "Photo");
  body.set("file", small, "photo.jpg");
  form.reset();
  queue(form, body, () => tile.remove(), null);
}

document.addEventListener("submit", (e) => {
  const form = e.target as HTMLFormElement;
  if (form.method === "get" && inApp && isPage(new URL(form.action))) {
    e.preventDefault();
    const url = new URL(form.action);
    for (const [k, v] of new FormData(form)) if (typeof v === "string" && v) url.searchParams.set(k, v);
    void go(url.href);
    return;
  }
  if (form.matches("[data-theme-form]")) {
    e.preventDefault();
    const button = e.submitter as HTMLButtonElement;
    document.documentElement.dataset.theme = button.value;
    for (const b of $$("button", form)) b.setAttribute("aria-pressed", String(b === button));
    void send(form.action, new FormData(form, button)).catch(() => toast("No signal. That was not saved.", true));
    return;
  }
  if (form.dataset.wait && e.submitter) {
    e.submitter.setAttribute("aria-busy", "true");
    form.classList.add("is-waiting");
    return;
  }
  if (!form.matches("[data-live]")) return;
  e.preventDefault();
  const body = new FormData(form, e.submitter);
  const hidden = $("[data-error]", form);
  if (hidden) hidden.hidden = true;
  $$("[aria-invalid]", form).forEach((el) => el.removeAttribute("aria-invalid"));
  const undo = OPTIMISTIC[form.dataset.optimistic ?? ""]?.(form) ?? nothing;
  form.closest("dialog")?.close();
  const menu = form.closest<HTMLElement>("[popover]");
  if (menu?.matches(":popover-open")) menu.hidePopover();
  queue(form, body, undo, e.submitter);
});

/* Dragging tickets */

let held: HTMLElement | null = null;
const moveForm = (ticket: HTMLElement, state: string): HTMLFormElement | null =>
  $$<HTMLInputElement>("input[name=state]", ticket).find((i) => i.value === state)?.form ?? null;
const targetOf = (e: DragEvent): HTMLElement | null =>
  e.target instanceof Element ? e.target.closest<HTMLElement>("[data-column], [data-day]") : null;
const accepts = (target: HTMLElement): boolean =>
  held !== null &&
  !target.contains(held) &&
  (target.dataset.column ? moveForm(held, target.dataset.column) !== null : target.dataset.day !== undefined);

document.addEventListener("dragstart", (e) => {
  held = e.target instanceof Element ? e.target.closest<HTMLElement>(".ticket[draggable]") : null;
  if (!held) return;
  held.classList.add("is-held");
  e.dataTransfer?.setData("text/plain", held.dataset.job ?? "");
  for (const el of $$("[data-column], [data-day]")) el.classList.toggle("can-drop", accepts(el));
});
document.addEventListener("dragover", (e) => {
  const target = targetOf(e);
  if (!target || !accepts(target)) return;
  e.preventDefault();
  if (!target.classList.contains("is-over")) {
    $$(".is-over").forEach((el) => el.classList.remove("is-over"));
    target.classList.add("is-over");
  }
});
document.addEventListener("dragend", () => {
  held?.classList.remove("is-held");
  held = null;
  $$(".can-drop, .is-over").forEach((el) => el.classList.remove("can-drop", "is-over"));
});
document.addEventListener("drop", (e) => {
  const target = targetOf(e);
  if (!held || !target || !accepts(target)) return;
  e.preventDefault();
  if (target.dataset.column) {
    moveForm(held, target.dataset.column)?.requestSubmit();
    return;
  }
  const form = document.createElement("form");
  form.action = "/app/do/jobs.schedule";
  const body = new FormData();
  body.set("id", held.dataset.job ?? "");
  body.set("day", target.dataset.day ?? "");
  queue(form, body, placeTicket(held, $("[data-stack]", target) ?? target), null);
});

/* Small things */

function filter(box: HTMLInputElement): void {
  const words = box.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let any = false;
  for (const el of $$("[data-find]", main())) {
    const found = words.every((w) => el.dataset.find?.includes(w));
    el.hidden = !found;
    any ||= found;
  }
  for (const column of $$("[data-column]", main())) {
    const tally = $("[data-tally]", column);
    if (tally) tally.textContent = String($$("[data-find]:not([hidden])", column).length);
  }
  const none = $("[data-no-match]", main());
  if (none) none.hidden = any;
}

function draw(): void {
  const box = $<HTMLInputElement>("[data-find-box]");
  if (box?.value) filter(box);
}

function addStep(after?: HTMLElement): void {
  const list = $("[data-steps]");
  const last = list?.lastElementChild;
  if (!list || !last) return;
  const row = last.cloneNode(true) as HTMLElement;
  const field = $<HTMLInputElement>("input", row);
  if (!field) return;
  field.value = "";
  if (after) after.after(row);
  else list.append(row);
  $$<HTMLInputElement>("input", list).forEach((el, i) => el.setAttribute("aria-label", `Step ${i + 1}`));
  field.focus();
}

function openDialog(button: HTMLElement): void {
  const dialog = document.getElementById(button.dataset.open ?? "");
  if (!(dialog instanceof HTMLDialogElement)) return;
  for (const el of $$("[data-fill]", dialog)) {
    const key = el.dataset.fill ?? "";
    const value = button.getAttribute(`data-set-${key}`) ?? "";
    if (el instanceof HTMLInputElement) el.value = value;
    else el.textContent = value;
  }
  dialog.showModal();
}

document.addEventListener("click", (e) => {
  const el = e.target instanceof Element ? e.target : null;
  if (!el) return;
  const opener = el.closest<HTMLElement>("[data-open]");
  if (opener) return openDialog(opener);
  if (el.closest("[data-close]")) return el.closest("dialog")?.close();
  if (el instanceof HTMLDialogElement && !("closedBy" in HTMLDialogElement.prototype)) {
    const r = el.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) el.close();
    return;
  }
  if (el.closest("[data-add-step]")) return addStep();
  const copy = el.closest("[data-copy]");
  if (copy) {
    const source = $<HTMLInputElement>("[data-copy-source]");
    if (source)
      navigator.clipboard.writeText(source.value).then(
        () => toast("Link copied."),
        () => source.select(),
      );
    return;
  }
  const a = pageLink(el);
  if (!a || !plainClick(e)) return;
  const unread = a.dataset.read;
  if (unread) {
    const body = new FormData();
    body.set("id", unread);
    void send("/app/do/inbox.read", body).catch(() => {});
  }
  e.preventDefault();
  void go(a.href);
});

document.addEventListener("keydown", (e) => {
  const step = e.target instanceof HTMLInputElement && e.target.name === "step" ? e.target.closest("li") : null;
  if (e.key === "Enter" && step) {
    e.preventDefault();
    addStep(step);
  }
});
document.addEventListener("input", (e) => {
  if (e.target instanceof HTMLInputElement && e.target.matches("[data-find-box]")) filter(e.target);
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (el instanceof HTMLSelectElement && el.matches("[data-auto]")) el.form?.requestSubmit();
  if (el instanceof HTMLInputElement && el.type === "file" && el.files?.[0] && el.form?.matches("[data-photo]"))
    void sendPhoto(el.form, el.files[0]);
});
addEventListener("pageshow", (e) => {
  if (e.persisted) $$(".is-waiting").forEach((el) => el.classList.remove("is-waiting"));
});
