/** Every workspace runs on UK time for now; a day is the text `YYYY-MM-DD`. */
export const TIME_ZONE = "Europe/London";

const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
const CLOCK = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

export const dayOf = (at: Date): string => DAY.format(at);
export const clockOf = (at: Date): string => CLOCK.format(at);

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const SPOKEN = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** A day as people say it, for messages: "Monday 28 December". */
export const spokenDay = (day: string): string =>
  SPOKEN.format(new Date(`${day}T00:00:00Z`)).replace(",", "");

/** The Monday of the week a day falls in. */
export function mondayOf(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}
