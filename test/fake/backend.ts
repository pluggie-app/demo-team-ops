import { answer } from "../../core/api";
import { Gateway } from "../../core/gateway";
import { FAKE_PROJECT, type FakePluggie } from "./pluggie";

/** What the Worker reaches: the fake platform, with our API function answering in this process. */
export function backend(fake: FakePluggie, after: (work: Promise<unknown>) => void): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes("/_fn/team-ops-api")) return fake.fetch(url, init);
    if (fake.down) return new Response("bad gateway", { status: 502 });
    const out = await answer(
      { gw: new Gateway(fake.url, "local", fake.fetch), apiUrl: fake.url, project: FAKE_PROJECT, now: new Date(), fetchFn: fake.fetch, after },
      JSON.parse(String(init?.body)),
    );
    return Response.json(out.body, { status: out.status });
  };
}
