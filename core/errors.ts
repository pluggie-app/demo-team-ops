/** Why an operation refused. The adapter turns a reason into words; the core never does. */
export const REASONS = {
  signed_out: 401,
  demo_over: 401,
  no_workspace: 409,
  not_allowed: 403,
  not_found: 404,
  invalid: 422,
  already_member: 409,
  invite_used: 409,
  taken: 409,
  wrong_state: 409,
  already_decided: 409,
  slot_taken: 409,
  not_enough_stock: 409,
  last_manager: 409,
  demo_only: 403,
  too_many_photos: 409,
  bad_photo: 422,
  busy: 429,
  full: 507,
  backend: 503,
} as const;

export type Reason = keyof typeof REASONS;

export class OpsError extends Error {
  override name = "OpsError";
  constructor(
    readonly reason: Reason,
    detail?: string,
  ) {
    super(detail ?? reason);
  }
  get status(): number {
    return REASONS[this.reason];
  }
}
