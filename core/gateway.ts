import { z } from "zod";
import { OpsError } from "./errors";
import { TABLES, WorkspaceRow, type RowOf, type Table } from "./model";

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface Where {
  field: string;
  op: "eq" | "ne" | "in" | "gte" | "gt" | "lt" | "lte";
  value: string | number | boolean | string[];
}
export interface Query {
  where?: Where[];
  orderBy?: { field: string; dir: "asc" | "desc" };
  limit?: number;
  offset?: number;
}

export const PAGE = 500;
export const BULK = 100;

const Listing = z.object({ data: z.array(z.unknown()), hasMore: z.boolean().optional() });
const Entry = z.object({ data: z.unknown() });
const Created = z.object({ id: z.string() });
const BulkAnswer = z.object({
  results: z.array(
    z.object({ status: z.number(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

/** A refused call, with the platform's own words kept for the log and never shown to a person. */
export class GatewayError extends Error {
  override name = "GatewayError";
  constructor(
    readonly status: number,
    readonly path: string,
    readonly body: string,
  ) {
    super(`${path}: ${status} ${body.slice(0, 300)}`);
  }
}

/** Pluggie as a function sees it: the function's own token, on its own project. */
export class Gateway {
  constructor(
    private readonly apiUrl: string,
    private readonly token: string,
    private readonly fetchFn: Fetch = fetch,
  ) {}

  async call(method: string, path: string, body?: unknown): Promise<unknown> {
    const send = this.fetchFn;
    const res = await send(this.apiUrl + path, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const answer = await res.text();
    if (!res.ok) throw new GatewayError(res.status, `${method} ${path}`, answer);
    return answer === "" ? null : (JSON.parse(answer) as unknown);
  }

  service(method: string, path: string, body?: unknown): Promise<unknown> {
    return this.call(method, `/api/v1/_svc/${path}`, body);
  }

  async query(collection: string, q: Query): Promise<{ rows: unknown[]; hasMore: boolean }> {
    const out = Listing.parse(
      await this.call("POST", `/api/v1/${collection}/query`, { limit: PAGE, ...q }),
    );
    return { rows: out.data, hasMore: out.hasMore ?? false };
  }

  /** One row by id, or null. The query endpoint cannot filter by id. */
  async row(collection: string, id: string): Promise<unknown> {
    if (!UUID.test(id)) return null;
    try {
      return Entry.parse(await this.call("GET", `/api/v1/${collection}/${id}`)).data;
    } catch (err) {
      if (err instanceof GatewayError && err.status === 404) return null;
      throw err;
    }
  }

  async create(collection: string, data: Record<string, unknown>): Promise<string> {
    return Created.parse(await this.call("POST", `/api/v1/${collection}`, data)).id;
  }

  async update(collection: string, id: string, data: Record<string, unknown>): Promise<void> {
    await this.call("PATCH", `/api/v1/${collection}/${encodeURIComponent(id)}`, data);
  }

  async createMany(collection: string, rows: Record<string, unknown>[]): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < rows.length; i += BULK) {
      const { results } = BulkAnswer.parse(
        await this.call("POST", `/api/v1/${collection}/bulk`, { create: rows.slice(i, i + BULK) }),
      );
      for (const r of results) {
        if (!r.id || r.status >= 300)
          throw new GatewayError(r.status, `bulk ${collection}`, r.error ?? "not created");
        ids.push(r.id);
      }
    }
    return ids;
  }

  async deleteMany(collection: string, ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += BULK) {
      const { results } = BulkAnswer.parse(
        await this.call("POST", `/api/v1/${collection}/bulk`, { delete: ids.slice(i, i + BULK) }),
      );
      const failed = results.find((r) => r.status >= 300 && r.status !== 404);
      if (failed)
        throw new GatewayError(failed.status, `bulk ${collection}`, failed.error ?? "not deleted");
    }
  }

  async workspace(id: string): Promise<WorkspaceRow | null> {
    const row = await this.row("workspaces", id);
    return row === null ? null : WorkspaceRow.parse(row);
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A unique value may repeat between workspaces, never inside one. */
export const scoped = (workspace: string, value: string): string =>
  `${workspace}:${value.trim().toLowerCase()}`;

/**
 * One workspace's rows. Every list carries the workspace filter and every row read by id is
 * checked against it, before any write too, so an id from another workspace is simply not found.
 */
export class Store {
  private people: Promise<RowOf<"members">[]> | null = null;

  constructor(
    readonly gw: Gateway,
    readonly workspace: string,
  ) {}

  /** Everyone in the workspace, read once per call: most screens need the names more than once. */
  members(): Promise<RowOf<"members">[]> {
    this.people ??= this.list("members");
    return this.people;
  }

  async list<T extends Table>(table: T, q: Query = {}): Promise<RowOf<T>[]> {
    const out: RowOf<T>[] = [];
    const where: Where[] = [
      { field: "workspace", op: "eq", value: this.workspace },
      ...(q.where ?? []),
    ];
    for (let offset = q.offset ?? 0; ; offset += PAGE) {
      const page = await this.gw.query(table, { ...q, where, offset });
      for (const row of page.rows) out.push(TABLES[table].parse(row) as RowOf<T>);
      if (q.limit !== undefined || !page.hasMore) return out;
    }
  }

  async get<T extends Table>(table: T, id: string): Promise<RowOf<T>> {
    const found = await this.gw.row(table, id);
    if (found === null) throw new OpsError("not_found");
    const row = TABLES[table].parse(found) as RowOf<T>;
    if (row.workspace !== this.workspace) throw new OpsError("not_found");
    return row;
  }

  create(table: Table, data: Record<string, unknown>): Promise<string> {
    return this.gw.create(table, { ...data, workspace: this.workspace });
  }

  createMany(table: Table, rows: Record<string, unknown>[]): Promise<string[]> {
    return this.gw.createMany(
      table,
      rows.map((r) => ({ ...r, workspace: this.workspace })),
    );
  }

  async update<T extends Table>(
    table: T,
    id: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    await this.get(table, id);
    await this.gw.update(table, id, data);
  }

  async remove(table: Table, id: string): Promise<void> {
    await this.get(table, id);
    await this.gw.deleteMany(table, [id]);
  }

  async clear(table: Table): Promise<void> {
    const rows = await this.list(table);
    await this.gw.deleteMany(
      table,
      rows.map((r) => r.id),
    );
  }
}

/** Runs a write whose only expected refusal is a unique value already in use. */
export async function unique<T>(write: Promise<T>, reason: "taken" | "slot_taken"): Promise<T> {
  try {
    return await write;
  } catch (err) {
    if (err instanceof GatewayError && (err.status === 409 || /unique|already/i.test(err.body)))
      throw new OpsError(reason);
    throw err;
  }
}
