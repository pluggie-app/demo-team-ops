export const ROLES = ["manager", "dispatcher", "technician"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "jobs.see_all",
  "jobs.plan",
  "shifts.plan",
  "sites.edit",
  "stock.edit",
  "requests.decide",
  "audit.read",
  "team.edit",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const GRANTED: Record<Role, ReadonlySet<Permission>> = {
  manager: new Set(PERMISSIONS),
  dispatcher: new Set<Permission>([
    "jobs.see_all",
    "jobs.plan",
    "shifts.plan",
    "sites.edit",
    "stock.edit",
    "requests.decide",
  ]),
  technician: new Set<Permission>(),
};

export const can = (role: Role, permission: Permission): boolean => GRANTED[role].has(permission);

/** A dispatcher signs off spending up to this many pounds; above it a manager decides. */
export const DISPATCHER_LIMIT = 250;

export function canDecide(
  me: { id: string; role: Role },
  request: { kind: string; amount: number; requested_by: string },
): boolean {
  if (!can(me.role, "requests.decide")) return false;
  if (me.role === "manager") return true;
  if (request.requested_by === me.id) return false;
  return request.kind !== "purchase" || request.amount <= DISPATCHER_LIMIT;
}
