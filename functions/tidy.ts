import { lateAlerts, removeExpired } from "../core/tidy";
import { gatewayFor, type FunctionEnv } from "./_run";

/** Runs on a schedule: removes sample companies whose day is over and flags late jobs. */
export default {
  async fetch(_request: Request, env: FunctionEnv): Promise<Response> {
    const gw = gatewayFor(env);
    const now = new Date();
    const removed = await removeExpired(gw, now, 10);
    const alerts = await lateAlerts(gw, now);
    return Response.json({ removed, alerts });
  },
};
