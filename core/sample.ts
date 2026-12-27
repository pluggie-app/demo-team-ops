import { Store, scoped, type Gateway } from "./gateway";
import type { ActivityKind, ChecklistItem, JobState, Photo, Priority, Slot } from "./model";
import type { Role } from "./roles";
import { randomKey, sha256 } from "./session";
import { tell } from "./context";
import { addDays, dayOf, mondayOf, spokenDay } from "./time";

/** A sample company lives a day at most: the oldest goes sooner when a new one needs its room. */
export const DEMO_HOURS = 24;
/** The project may hold 1,000 entries, and a sample company takes about 80. */
export const MAX_DEMOS = 8;
export const DEMO_KEEP_MINUTES = 30;
export const SAMPLE_COMPANY = "Harbour & Hale Building Services";

type Key = string;

const PEOPLE: [Key, string, Role, string][] = [
  ["priya", "Priya Raman", "manager", "Runs the company"],
  ["tom", "Tom Okafor", "dispatcher", "Plans the day"],
  ["ada", "Ada Whitlock", "technician", "Gas, heating, hot water"],
  ["ben", "Ben Sorley", "technician", "Electrical, fire alarms"],
  ["marek", "Marek Nowak", "technician", "Plumbing, drainage"],
  ["sana", "Sana Iqbal", "technician", "Air conditioning, ventilation"],
];

const SITES: [Key, string, string, string, string, string, string][] = [
  ["school", "Larkfield Primary School", "Main building", "14 Larkfield Road, Bristol", "Site office", "0117 496 0110", "Sign in at reception. No drilling during lessons."],
  ["bakery", "Crumb Street Bakery", "Shop and ovens", "3 Crumb Street, Bristol", "Shop manager", "0117 496 0121", "Ovens run until 11:00. Use the yard door."],
  ["flats", "Quayside Court", "Plant room, block B", "Quayside Court, Bristol", "Building manager", "0117 496 0134", "Key safe by the bin store. Ask the office for the code."],
  ["clinic", "Fernbank Dental", "First floor", "88 Fernbank Avenue, Bath", "Practice manager", "01632 960 127", "Surgeries are in use until 17:00."],
  ["gym", "Ironworks Gym", "Changing rooms", "Unit 6, Ironworks Yard, Bristol", "Duty manager", "0117 496 0157", "Park in the loading bay."],
];

interface SampleJob {
  title: string;
  details: string;
  site: Key;
  who: Key | "";
  day: number | null;
  start: string;
  hours: number;
  priority: Priority;
  state: JobState;
  sign?: boolean;
  steps: string[];
  ticked?: number;
  photos?: [string, string][];
}

const JOBS: SampleJob[] = [
  { title: "Boiler losing pressure", details: "Pressure drops to 0.4 bar overnight. Check the expansion vessel first, then the pressure relief valve.", site: "flats", who: "ada", day: 0, start: "08:00", hours: 2.5, priority: "urgent", state: "in_progress", sign: true, steps: ["Isolate the boiler and note the cold pressure", "Test the expansion vessel charge", "Check the relief valve for passing water", "Refill to 1.2 bar and bleed", "Run for 20 minutes and check again"], ticked: 2, photos: [["Pressure gauge on arrival", "gauge"], ["Expansion vessel", "vessel"]] },
  { title: "Annual boiler service", details: "Service both boilers and leave the record in the plant room folder.", site: "school", who: "ada", day: 0, start: "11:30", hours: 2, priority: "normal", state: "todo", steps: ["Visual check and flue test", "Clean the burner and condensate trap", "Combustion readings", "Fill in the service record"] },
  { title: "Kitchen tap keeps dripping", details: "Staff kitchen, ground floor. Take a cartridge kit.", site: "school", who: "ada", day: 0, start: "14:30", hours: 1, priority: "low", state: "todo", steps: ["Isolate the supply", "Replace the cartridge", "Check for leaks"] },
  { title: "Fire alarm quarterly test", details: "Sound the alarm with the practice manager present. Warn the shop below first.", site: "clinic", who: "ben", day: 0, start: "08:30", hours: 1.5, priority: "high", state: "review", sign: true, steps: ["Tell the monitoring centre", "Test one call point per zone", "Check batteries and panel log", "Reset and tell the centre"], ticked: 4, photos: [["Panel after reset", "panel"]] },
  { title: "Oven circuit trips at start-up", details: "Trips when both decks heat together. Meter each element.", site: "bakery", who: "ben", day: 0, start: "11:00", hours: 3, priority: "urgent", state: "blocked", steps: ["Meter both deck elements", "Check the contactor", "Fit the replacement contactor", "Test both decks from cold"], ticked: 2 },
  { title: "Clear shower drains", details: "Two of the men's showers back up at busy times.", site: "gym", who: "marek", day: 0, start: "07:30", hours: 2, priority: "normal", state: "done", steps: ["Lift the traps", "Jet the branch line", "Flow test"], ticked: 3 },
  { title: "Fit thermostatic shower valves", details: "Six valves. The gym closes that end from 13:00.", site: "gym", who: "marek", day: 0, start: "13:00", hours: 4, priority: "high", state: "todo", sign: true, steps: ["Isolate hot and cold", "Fit six valves", "Set to 41 degrees", "Record each outlet temperature"] },
  { title: "Air handling filter change", details: "Eight panel filters, both units.", site: "clinic", who: "sana", day: 0, start: "09:00", hours: 2, priority: "normal", state: "in_progress", steps: ["Lock off the fans", "Change unit one filters", "Change unit two filters", "Reset the hours counter"], ticked: 1 },
  { title: "Replace emergency lights", details: "Three failed in the last test: stair B, hall and boiler room.", site: "school", who: "ben", day: -3, start: "09:00", hours: 2, priority: "high", state: "todo", steps: ["Replace stair B fitting", "Replace hall fitting", "Replace boiler room fitting", "Three-hour test"] },
  { title: "Cold room not holding temperature", details: "Sits at 9 degrees. The door seal looks worn.", site: "bakery", who: "sana", day: 1, start: "07:00", hours: 3, priority: "high", state: "todo", steps: ["Check the door seal", "Check refrigerant pressures", "Clean the condenser"] },
  { title: "Water hygiene temperature checks", details: "Monthly round of the sentinel taps.", site: "flats", who: "marek", day: 1, start: "09:00", hours: 1.5, priority: "normal", state: "todo", steps: ["Block A taps", "Block B taps", "Enter the readings"] },
  { title: "Radiators cold on the top floor", details: "Probably air in the system. Bleed and balance.", site: "school", who: "ada", day: 1, start: "08:00", hours: 3, priority: "normal", state: "todo", steps: ["Bleed all top floor radiators", "Balance the return valves", "Check the pump setting"] },
  { title: "Extractor fan survey", details: "Quote for two new fans in the changing rooms.", site: "gym", who: "sana", day: 2, start: "10:00", hours: 1.5, priority: "low", state: "todo", steps: ["Measure the duct runs", "Photograph both walls"] },
  { title: "Distribution board labelling", details: "Labels are missing after the refit.", site: "bakery", who: "ben", day: 3, start: "13:00", hours: 2, priority: "normal", state: "todo", steps: ["Trace each circuit", "Print and fit the labels"] },
  { title: "Leak under reception sink", details: "The client called this morning. A bucket is catching it for now.", site: "clinic", who: "", day: null, start: "", hours: 1, priority: "urgent", state: "todo", steps: ["Find the leak", "Repair or replace the trap"] },
  { title: "Quote for smart heating controls", details: "They want separate control for each landing.", site: "flats", who: "", day: null, start: "", hours: 2, priority: "low", state: "todo", steps: [] },
];

const STOCK: [string, string, number, number, string][] = [
  ["EXP-12", "Expansion vessel, 12 litre", 1, 2, "Van 1"],
  ["CON-25", "Contactor, 25 A", 0, 2, "Workshop, shelf C"],
  ["VAL-TMV", "Thermostatic mixing valve", 8, 4, "Workshop, shelf A"],
  ["FIL-G4", "Panel filter G4, 592 mm", 22, 10, "Workshop, floor"],
  ["TAP-CRT", "Tap cartridge kit", 14, 6, "Van 1"],
  ["EML-3H", "Emergency light, 3 hour", 3, 4, "Workshop, shelf C"],
  ["PTFE-12", "PTFE tape, 12 mm", 40, 12, "All vans"],
  ["SMK-OPT", "Optical smoke detector", 9, 5, "Workshop, shelf C"],
];

const KIT: [string, string, "available" | "checked_out" | "in_repair", Key | "", number][] = [
  ["K-01", "Flue gas analyser", "checked_out", "ada", 41],
  ["K-02", "Multifunction tester", "checked_out", "ben", 12],
  ["K-03", "Drain jetter", "available", "", -4],
  ["K-04", "Thermal camera", "available", "", 96],
  ["K-05", "Refrigerant gauges", "checked_out", "sana", 60],
  ["K-06", "Core drill", "in_repair", "", 20],
];

const need = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`the sample company has no ${what}`);
  return value;
};

const ROUTE: Record<JobState, readonly JobState[]> = {
  todo: [],
  in_progress: ["in_progress"],
  blocked: ["in_progress", "blocked"],
  review: ["in_progress", "review"],
  done: ["in_progress", "done"],
};

const STEP_ID = (job: number, at: number): string => `s${job}-${at}`;

/** Builds one private sample company and answers with the key that opens it. */
export async function startDemo(
  gw: Gateway,
  now: Date,
  after: (work: Promise<unknown>) => void,
): Promise<{ workspace: string; key: string; expires_at: string }> {
  const key = randomKey();
  const today = dayOf(now);
  const expires_at = new Date(now.getTime() + DEMO_HOURS * 3_600_000).toISOString();
  const workspace = await gw.create("workspaces", {
    name: SAMPLE_COMPANY,
    trade: "facilities",
    kind: "demo",
    guest_hash: await sha256(key),
    expires_at,
  });
  const store = new Store(gw, workspace);
  const ago = (minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();

  const [memberIds, siteIds] = await Promise.all([
    store.createMany(
      "members",
      PEOPLE.map(([slug, name, role, skills], i) => ({
        user_id: `demo:${workspace}:${slug}`,
        name,
        email: `${slug}@example.com`,
        phone: `07700 900${120 + i}`,
        role,
        skills,
        active: true,
      })),
    ),
    store.createMany(
      "sites",
      SITES.map(([, client, name, address, contact, phone, access_notes]) => ({
        client,
        name,
        address,
        contact,
        phone,
        access_notes,
      })),
    ),
  ]);
  const people = new Map(PEOPLE.map(([slug], i) => [slug, need(memberIds[i], slug)]));
  const sites = new Map(SITES.map(([slug], i) => [slug, need(siteIds[i], slug)]));
  const who = (slug: Key): string => (slug === "" ? "" : need(people.get(slug), slug));

  const jobRows = JOBS.map((j, n) => ({
    seq: 1001 + n,
    key: scoped(workspace, String(1001 + n)),
    title: j.title,
    details: j.details,
    site_id: need(sites.get(j.site), j.site),
    assignee: who(j.who),
    day: j.day === null ? null : addDays(today, j.day),
    start: j.start,
    hours: j.hours,
    priority: j.priority,
    state: "todo",
    needs_sign_off: j.sign ?? false,
    checklist: j.steps.map(
      (text, i): ChecklistItem => ({
        id: STEP_ID(n, i),
        text,
        done: i < (j.ticked ?? 0),
        by: i < (j.ticked ?? 0) ? who(j.who) : null,
      }),
    ),
    photos: (j.photos ?? []).map(
      ([name, sample], i): Photo => ({
        id: `sample-${n}-${i}`,
        name,
        sample,
        by: need(
          PEOPLE.find(([slug]) => slug === j.who),
          j.who,
        )[1],
        at: ago(40 + i * 6),
      }),
    ),
  }));

  const monday = mondayOf(today);
  const crew = PEOPLE.filter(([, , role]) => role === "technician");
  const USUAL_SLOT: Record<string, Slot> = { ada: "early", ben: "early", marek: "midday", sana: "midday" };
  const planned = crew.flatMap(([slug]) =>
    [0, 1, 2, 3, 4]
      .filter((d) => !(slug === "marek" && d === 4) && !(slug === "sana" && d === 2))
      .map((d) => ({ slug, day: addDays(monday, d), slot: need(USUAL_SLOT[slug], slug) })),
  );
  planned.push({ slug: "ben", day: addDays(monday, 5), slot: "early" });
  // The sample has work all day whatever the weekday, so today the whole crew is on.
  for (const [slug] of crew)
    for (const slot of ["early", "midday"] as const)
      if (!planned.some((s) => s.slug === slug && s.day === today && s.slot === slot))
        planned.push({ slug, day: today, slot });
  const shiftRows = planned.map((s) => ({
    member: who(s.slug),
    day: s.day,
    slot: s.slot,
    key: scoped(workspace, `${who(s.slug)}:${s.day}:${s.slot}`),
    note: "",
  }));

  const jobIds = await store.createMany("work_orders", jobRows);
  // A job starts at `todo` and the workflow moves it from there, for sample jobs too.
  await Promise.all(
    JOBS.map(async (j, n) => {
      for (const state of ROUTE[j.state])
        await gw.update("work_orders", need(jobIds[n], `job ${n}`), {
          state,
          ...(state === "done" ? { finished_at: ago(25) } : {}),
        });
    }),
  );
  const jobAt = (n: number): string => need(jobIds[n], `job ${n}`);
  const labelAt = (n: number): string => `TB-${1001 + n} ${need(JOBS[n], `job ${n}`).title}`;
  const log = (
    minutes: number,
    slug: Key,
    action: ActivityKind,
    job: number,
    detail = "",
  ): Record<string, unknown> => ({
    actor: who(slug),
    action,
    subject: `job:${jobAt(job)}`,
    label: labelAt(job),
    detail,
    at: ago(minutes),
  });

  await Promise.all([
    store.createMany("shifts", shiftRows),
    store.createMany(
      "stock_items",
      STOCK.map(([sku, name, quantity, reorder_level, location]) => ({
        sku,
        key: scoped(workspace, sku),
        name,
        quantity,
        reorder_level,
        location,
      })),
    ),
    store.createMany(
      "equipment_items",
      KIT.map(([tag, name, state, holder, due]) => ({
        tag,
        key: scoped(workspace, tag),
        name,
        state,
        holder: who(holder),
        service_due: addDays(today, due),
      })),
    ),
    store.createMany("requests", [
      { kind: "sign_off", summary: `Sign off ${labelAt(3)}`, amount: 0, job: jobAt(3), requested_by: who("ben"), state: "pending", at: ago(22) },
      { kind: "purchase", summary: "Two 25 A contactors for the bakery oven", amount: 84, job: jobAt(4), requested_by: who("ben"), state: "pending", at: ago(35) },
      { kind: "purchase", summary: "New hose set for the drain jetter", amount: 410, job: "", requested_by: who("marek"), state: "pending", at: ago(190) },
      { kind: "time_off", summary: "Friday off next week", amount: 0, job: "", requested_by: who("ada"), state: "pending", at: ago(1500) },
      { kind: "purchase", summary: "Box of panel filters", amount: 126, job: "", requested_by: who("sana"), state: "pending", at: ago(2900) },
    ]).then((ids) =>
      gw.update("requests", need(ids[4], "decided request"), {
        state: "approved",
        decided_by: who("tom"),
        note: "Use the trade account.",
      }),
    ),
    store.createMany("activity", [
      log(2900, "tom", "job.created", 0),
      log(2890, "tom", "job.created", 3),
      log(2880, "tom", "job.created", 4),
      log(185, "marek", "job.moved", 5, "todo>in_progress"),
      log(120, "ben", "job.moved", 3, "todo>in_progress"),
      log(96, "ada", "job.moved", 0, "todo>in_progress"),
      log(80, "ada", "job.checked", 0, "Isolate the boiler and note the cold pressure"),
      log(62, "ada", "job.note", 0, "0.4 bar cold. The vessel sounds full of water when tapped."),
      log(46, "ada", "job.photo", 0, "Expansion vessel"),
      log(44, "ada", "job.checked", 0, "Test the expansion vessel charge"),
      log(58, "sana", "job.moved", 7, "todo>in_progress"),
      log(50, "ben", "job.moved", 4, "todo>in_progress"),
      log(37, "ben", "job.note", 4, "The contactor is burnt. None left in the workshop, so I have asked for two."),
      log(36, "ben", "job.moved", 4, "in_progress>blocked"),
      log(25, "marek", "job.moved", 5, "in_progress>done"),
      log(22, "ben", "job.moved", 3, "in_progress>review"),
    ]),
  ]);

  after(
    Promise.all([
      tell(gw, "request-made", [who("priya")], { who: "Marek Nowak", summary: "New hose set for the drain jetter" }, `demo1:${workspace}`),
      tell(gw, "request-made", [who("priya")], { who: "Ben Sorley", summary: `Sign off ${labelAt(3)}` }, `demo2:${workspace}`),
      tell(gw, "job-assigned", [who("ada")], { job: labelAt(0), day: spokenDay(today), id: jobAt(0) }, `demo3:${workspace}`),
      tell(gw, "job-assigned", [who("ada")], { job: labelAt(11), day: spokenDay(addDays(today, 1)), id: jobAt(11) }, `demo4:${workspace}`),
    ]),
  );
  return { workspace, key, expires_at };
}
