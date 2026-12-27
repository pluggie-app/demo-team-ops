import { tell } from "./context";
import { GatewayError, Store, type Gateway } from "./gateway";
import { jobNumber } from "./jobs";
import { TABLES, WorkspaceRow, type Table } from "./model";
import { addDays, dayOf } from "./time";

const OWNED = Object.keys(TABLES) as Table[];

async function removeWorkspace(gw: Gateway, workspace: string): Promise<void> {
  const store = new Store(gw, workspace);
  const jobs = await store.list("work_orders");
  const uploads = jobs.flatMap((j) => j.photos.filter((p) => !p.sample).map((p) => p.id));
  await Promise.all(
    uploads.map(async (id) => {
      try {
        await gw.service("DELETE", `media/attachments/${id}`);
      } catch (err) {
        if (!(err instanceof GatewayError && err.status === 404)) throw err;
      }
    }),
  );
  await Promise.all(OWNED.map((table) => store.clear(table)));
  // The workspace row goes last, so a run that stops half way is picked up again.
  await gw.deleteMany("workspaces", [workspace]);
}

/** Removes sample companies whose day is over, oldest first. Real companies are never touched. */
export async function removeExpired(gw: Gateway, now: Date, limit: number): Promise<number> {
  const { rows } = await gw.query("workspaces", {
    where: [
      { field: "kind", op: "eq", value: "demo" },
      { field: "expires_at", op: "lt", value: now.toISOString() },
    ],
    orderBy: { field: "expires_at", dir: "asc" },
    limit,
  });
  const expired = rows.map((r) => WorkspaceRow.parse(r)).filter((w) => w.kind === "demo");
  for (const w of expired) await removeWorkspace(gw, w.id);
  return expired.length;
}

/** Tells the person on each late job, once per job and day. */
export async function lateAlerts(gw: Gateway, now: Date): Promise<number> {
  const today = dayOf(now);
  const { rows } = await gw.query("workspaces", {
    where: [{ field: "kind", op: "eq", value: "live" }],
  });
  let sent = 0;
  for (const w of rows.map((r) => WorkspaceRow.parse(r))) {
    const store = new Store(gw, w.id);
    const late = await store.list("work_orders", {
      where: [
        { field: "state", op: "ne", value: "done" },
        { field: "day", op: "lt", value: today },
        { field: "day", op: "gte", value: addDays(today, -60) },
      ],
    });
    for (const job of late) {
      if (!job.assignee || job.late_alert_on === today) continue;
      await tell(
        gw,
        "job-late",
        [job.assignee],
        { job: `${jobNumber(job.seq)} ${job.title}`, day: job.day ?? "", id: job.id },
        `late:${job.id}:${today}`,
      );
      await gw.update("work_orders", job.id, { late_alert_on: today });
      sent += 1;
    }
  }
  return sent;
}
