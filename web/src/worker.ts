import { handle } from "./app.js";
import { tidy } from "./backend.js";
import { Env } from "./visit.js";

export default {
  fetch: (request: Request, env: Record<string, unknown>): Promise<Response> =>
    handle(request, env),
  scheduled: (_event: unknown, env: Record<string, unknown>): Promise<void> => tidy(Env.parse(env)),
};
