import { generateKeyPairSync, randomUUID, sign, type KeyObject } from "node:crypto";
import { z } from "zod";
import { MOVES } from "../../core/model";

/** An in-memory Pluggie: the parts this app uses, for the tests and for the local dev server. */

type Row = Record<string, unknown> & { id: string };
type Condition = { field: string; op: string; value: unknown };
interface Account {
  id: string;
  email: string;
  password: string;
  name: string;
}
interface Message {
  id: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const UNIQUE: Record<string, string[]> = {
  members: ["user_id"],
  invites: ["code_hash"],
  work_orders: ["key"],
  shifts: ["key"],
  stock_items: ["key"],
  equipment_items: ["key"],
};
const DATES = new Set(["day", "expires_at", "finished_at", "late_alert_on", "service_due", "at"]);
const START: Record<string, string> = { work_orders: "todo", requests: "pending" };

const TEMPLATES: Record<string, [string, string, string]> = {
  "job-assigned": ["New job for you", "{{job}}. Planned for {{day}}.", "/app/jobs/{{id}}"],
  "job-late": ["This job is late", "{{job}} was planned for {{day}}.", "/app/jobs/{{id}}"],
  "request-made": ["{{who}} needs a decision", "{{summary}}", "/app/approvals"],
  "request-decided": ["Your request was {{decision}}", "{{summary}}. {{note}}", "/app/approvals"],
  "shift-planned": ["New shift", "{{day}}, {{slot}} shift.", "/app/shifts"],
};

const QueryBody = z.object({
  where: z
    .array(z.object({ field: z.string(), op: z.string(), value: z.unknown() }))
    .default([]),
  orderBy: z.object({ field: z.string(), dir: z.enum(["asc", "desc"]) }).optional(),
  limit: z.number().max(500).default(100),
  offset: z.number().default(0),
});
const BulkBody = z.object({
  create: z.array(z.record(z.string(), z.unknown())).default([]),
  delete: z.array(z.string()).default([]),
});

const instant = (v: unknown): unknown =>
  typeof v === "string" && v !== "" ? new Date(v).toISOString() : v;

function matches(row: Row, c: Condition): boolean {
  const date = DATES.has(c.field);
  const have = (date ? instant(row[c.field]) : row[c.field]) as string | number | undefined | null;
  const want = (date ? instant(c.value) : c.value) as string | number;
  if (have === undefined || have === null) return false;
  switch (c.op) {
    case "eq":
      return have === want;
    case "ne":
      return have !== want;
    case "in":
      return (c.value as unknown[]).includes(have);
    case "gt":
      return have > want;
    case "gte":
      return have >= want;
    case "lt":
      return have < want;
    case "lte":
      return have <= want;
    default:
      throw new Error(`the fake has no operator ${c.op}`);
  }
}

class Refused extends Error {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {
    super(JSON.stringify(body));
  }
}

const b64 = (v: string | Buffer): string => Buffer.from(v).toString("base64url");

export const FAKE_PROJECT = "00000000-0000-4000-8000-000000000001";

export class FakePluggie {
  readonly rows = new Map<string, Map<string, Row>>();
  readonly inbox = new Map<string, Message[]>();
  readonly files = new Map<string, { type: string; data: string }>();
  readonly accounts = new Map<string, Account>();
  private readonly refresh = new Map<string, string>();
  private readonly publicKey: KeyObject;
  private readonly privateKey: KeyObject;
  authOn = true;
  down = false;
  /** What Pluggie's free plan holds. */
  entryCap = 1000;

  entryCount(): number {
    return [...this.rows.values()].reduce((n, t) => n + t.size, 0);
  }

  constructor(readonly url: string) {
    const pair = generateKeyPairSync("ed25519");
    this.publicKey = pair.publicKey;
    this.privateKey = pair.privateKey;
  }

  table(name: string): Map<string, Row> {
    let t = this.rows.get(name);
    if (!t) this.rows.set(name, (t = new Map()));
    return t;
  }

  issue(account: Account, seconds = 600): string {
    const now = Math.floor(Date.now() / 1000);
    const head = b64(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: "k1" }));
    const body = b64(
      JSON.stringify({
        iss: `${this.url}/api/v1/_svc/auth/id/${FAKE_PROJECT}`,
        sub: account.id,
        env: FAKE_PROJECT,
        email: account.email,
        name: account.name,
        iat: now,
        exp: now + seconds,
      }),
    );
    const signature = sign(null, Buffer.from(`${head}.${body}`), this.privateKey);
    return `${head}.${body}.${b64(signature)}`;
  }

  register(email: string, password: string, name: string): Account {
    const account = { id: `usr_${randomUUID().replaceAll("-", "")}`, email, password, name };
    this.accounts.set(email, account);
    return account;
  }

  readonly fetch = async (input: string, init: RequestInit = {}): Promise<Response> => {
    if (this.down) return new Response("bad gateway", { status: 502 });
    const url = new URL(input);
    const method = init.method ?? "GET";
    const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    try {
      const out = this.route(method, url, body);
      return out === null ? new Response(null, { status: 204 }) : Response.json(out);
    } catch (err) {
      if (err instanceof Refused) return Response.json(err.body, { status: err.status });
      throw err;
    }
  };

  private route(method: string, url: URL, body: unknown): unknown {
    const path = url.pathname.replace(/^\/api\/v1\//, "");
    const auth = /^_svc\/auth\/id\/[^/]+\/(.+)$/.exec(path)?.[1];
    if (auth) return this.auth(auth, body);
    const box = /^_svc\/notify\/inbox\/([^/]+)(\/read)?$/.exec(path);
    if (box?.[1]) {
      const list = this.inbox.get(decodeURIComponent(box[1])) ?? [];
      if (box[2]) {
        const { ids } = z.object({ ids: z.array(z.string()).optional() }).parse(body);
        for (const m of list) if (!ids || ids.includes(m.id)) m.readAt ??= new Date().toISOString();
        return { unread: list.filter((m) => !m.readAt).length };
      }
      const limit = Number(url.searchParams.get("limit") ?? 50);
      return { items: list.slice(0, limit), unread: list.filter((m) => !m.readAt).length };
    }
    if (path === "_svc/notify/send") return this.notify(body);
    if (path === "_svc/media/attachments") {
      const file = z.object({ contentType: z.string(), dataBase64: z.string() }).parse(body);
      const id = randomUUID();
      this.files.set(id, { type: file.contentType, data: file.dataBase64 });
      return { id };
    }
    const file = /^_svc\/media\/attachments\/([^/]+)(\/link)?$/.exec(path);
    if (file?.[1]) {
      const found = this.files.get(file[1]);
      if (!found) throw new Refused(404, { error: "not found" });
      if (method === "DELETE") {
        this.files.delete(file[1]);
        return null;
      }
      return { url: `data:${found.type};base64,${found.data}` };
    }
    const [collection = "", rest] = path.split("/");
    if (rest === "query") return this.query(collection, body);
    if (rest === "bulk") return this.bulk(collection, body);
    if (method === "POST") return this.insert(collection, body as Record<string, unknown>);
    if (method === "GET" && rest) {
      const row = this.table(collection).get(rest);
      if (!row) throw new Refused(404, { error: "not found" });
      return { data: structuredClone(row) };
    }
    if (method === "PATCH" && rest) return this.patch(collection, rest, body as object);
    throw new Refused(404, { error: `no route ${method} ${path}` });
  }

  private query(collection: string, body: unknown) {
    const q = QueryBody.parse(body);
    if (q.where.some((c) => c.field === "id"))
      throw new Refused(422, { error: 'unknown or non-public filter field "id"' });
    let rows = [...this.table(collection).values()].filter((r) =>
      q.where.every((c) => matches(r, c)),
    );
    const order = q.orderBy;
    if (order)
      rows = rows.sort((a, b) => {
        const [x, y] = [a[order.field] as string, b[order.field] as string];
        return (x < y ? -1 : x > y ? 1 : 0) * (order.dir === "asc" ? 1 : -1);
      });
    const page = rows.slice(q.offset, q.offset + q.limit);
    return { data: structuredClone(page), hasMore: rows.length > q.offset + q.limit };
  }

  private clean(data: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, DATES.has(k) ? instant(v) : v]),
    );
  }

  private insert(collection: string, data: Record<string, unknown>): Row {
    if (this.entryCount() >= this.entryCap)
      throw new Refused(429, { error: "sandbox cap reached: entries", code: "E_CAP_REACHED" });
    const table = this.table(collection);
    for (const field of UNIQUE[collection] ?? [])
      if ([...table.values()].some((r) => r[field] === data[field]))
        throw new Refused(422, { error: `${field} must be unique` });
    const start = START[collection];
    if (start && data.state !== start)
      throw new Refused(422, { error: `workflow must start at ${start}` });
    const row: Row = { ...structuredClone(this.clean(data)), id: randomUUID() };
    table.set(row.id, row);
    return row;
  }

  private patch(collection: string, id: string, data: object): Row {
    const row = this.table(collection).get(id);
    if (!row) throw new Refused(404, { error: "not found" });
    const next = data as Record<string, unknown>;
    if (START[collection] && next.state !== undefined && next.state !== row.state) {
      const from = row.state as keyof typeof MOVES;
      const moves: readonly string[] =
        collection === "work_orders" ? MOVES[from] : row.state === "pending" ? ["approved", "rejected"] : [];
      if (!moves.includes(String(next.state)))
        throw new Refused(422, { error: `no transition from ${String(row.state)}` });
    }
    Object.assign(row, structuredClone(this.clean(next)));
    return row;
  }

  private bulk(collection: string, body: unknown) {
    const { create, delete: ids } = BulkBody.parse(body);
    if (create.length + ids.length > 100) throw new Refused(422, { error: "at most 100 items" });
    const one = (op: string, work: () => string) => {
      try {
        return { op, status: op === "create" ? 201 : 204, id: work() };
      } catch (err) {
        if (err instanceof Refused) return { op, status: err.status, error: err.message };
        throw err;
      }
    };
    return {
      results: [
        ...create.map((d) => one("create", () => this.insert(collection, d).id)),
        ...ids.map((id) =>
          one("delete", () => {
            if (!this.table(collection).delete(id)) throw new Refused(404, { error: "not found" });
            return id;
          }),
        ),
      ],
    };
  }

  private notify(body: unknown) {
    const m = z
      .object({
        template: z.string(),
        to: z.object({ userId: z.string() }),
        variables: z.record(z.string(), z.string()),
      })
      .parse(body);
    const template = TEMPLATES[m.template];
    if (!template) throw new Refused(404, { error: `no template ${m.template}` });
    const fill = (t: string) => t.replace(/\{\{(\w+)\}\}/g, (_, k: string) => m.variables[k] ?? "");
    const list = this.inbox.get(m.to.userId) ?? [];
    list.unshift({
      id: randomUUID(),
      title: fill(template[0]),
      body: fill(template[1]),
      link: fill(template[2]),
      readAt: null,
      createdAt: new Date().toISOString(),
    });
    this.inbox.set(m.to.userId, list);
    return { id: randomUUID() };
  }

  private session(account: Account) {
    const refreshToken = randomUUID();
    this.refresh.set(refreshToken, account.email);
    return {
      status: "signed_in",
      accessToken: this.issue(account),
      tokenType: "Bearer",
      expiresIn: 600,
      refreshToken,
      refreshExpiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      user: { id: account.id, email: account.email, name: account.name },
    };
  }

  private auth(path: string, body: unknown): unknown {
    if (!this.authOn)
      throw new Refused(404, {
        error: "Auth is not enabled for this environment.",
        code: "E_AUTH_NOT_FOUND",
      });
    if (path === ".well-known/jwks.json") {
      const jwk = this.publicKey.export({ format: "jwk" });
      return { keys: [{ ...jwk, kid: "k1", alg: "EdDSA", use: "sig" }] };
    }
    const input = z
      .object({
        email: z.string().optional(),
        password: z.string().optional(),
        name: z.string().optional(),
        refreshToken: z.string().optional(),
      })
      .parse(body);
    if (path === "sign-up") {
      if (!input.email || !input.password || input.password.length < 8)
        throw new Refused(422, { error: "weak password", code: "E_AUTH_WEAK_PASSWORD" });
      if (this.accounts.has(input.email))
        throw new Refused(409, { error: "taken", code: "E_AUTH_EMAIL_TAKEN" });
      return this.session(this.register(input.email, input.password, input.name ?? ""));
    }
    if (path === "sign-in") {
      const account = this.accounts.get(input.email ?? "");
      if (!account || account.password !== input.password)
        throw new Refused(401, { error: "wrong", code: "E_AUTH_INVALID_CREDENTIALS" });
      return this.session(account);
    }
    const email = this.refresh.get(input.refreshToken ?? "");
    this.refresh.delete(input.refreshToken ?? "");
    if (path === "sign-out") return null;
    const account = this.accounts.get(email ?? "");
    if (path === "refresh" && account) return this.session(account);
    throw new Refused(401, { error: "refused", code: "E_AUTH_SESSION_INVALID" });
  }
}
