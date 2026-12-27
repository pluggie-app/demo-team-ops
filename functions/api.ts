import { answer } from "../core/api";
import { gatewayFor, inBackground, type FunctionContext, type FunctionEnv } from "./_run";

export default {
  async fetch(request: Request, env: FunctionEnv, ctx: FunctionContext): Promise<Response> {
    const body = (await request.json().catch(() => null)) as unknown;
    const out = await answer(
      {
        gw: gatewayFor(env),
        apiUrl: env.PLUGGIE_API_URL,
        project: env.PLUGGIE_PROJECT_ID,
        now: new Date(),
        fetchFn: (url, init) => fetch(url, init),
        after: inBackground(ctx, "background work"),
      },
      body,
    );
    return Response.json(out.body, { status: out.status });
  },
};
