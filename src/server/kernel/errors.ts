// Errors the app knows how to turn into HTTP responses. Anything else is a 500.
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, "not_found", `${what} not found`);
export const forbidden = (permission: string) =>
  new AppError(403, "forbidden", `missing permission ${permission}`);
export const unauthorized = () => new AppError(401, "unauthorized", "sign in first");
export const conflict = (code: string, message: string) => new AppError(409, code, message);
export const invalid = (message: string) => new AppError(400, "invalid", message);

// Postgres error codes we turn into clear messages.
export function fromPgError(e: unknown): AppError | null {
  const err = e as { code?: string; constraint?: string; message?: string };
  if (err?.code === "23P01" && err.constraint === "bookings_no_overlap") {
    return conflict("slot_taken", "this provider already has a booking at that time");
  }
  // The database's own wording names tables and constraints; keep that out of answers.
  if (err?.code === "23505") return conflict("duplicate", "this record already exists");
  // An id that is not a UUID can never name a record; a reference to a record that is not there is a bad request.
  if (err?.code === "22P02") return new AppError(404, "not_found", "not found");
  if (err?.code === "23503") return new AppError(400, "invalid", "this refers to a record that does not exist or is still in use");
  if (err?.code === "23514" || err?.code === "23000") return conflict("rejected", err.message ?? "rejected");
  return null;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const LONG_TOKEN = /[A-Za-z0-9_\-+/=]{32,}/g;

/** Hides emails and long tokens (session, recovery, invitation, API keys) in text that goes to the logs. */
export function redact(text: string): string {
  return text.replace(EMAIL, "[email]").replace(LONG_TOKEN, "[token]");
}

/**
 * Logs an unexpected error without personal data or secrets: the database's
 * "detail" (which repeats row values) and query parameters are left out.
 */
export function logError(context: string, e: unknown): void {
  const err = e as { name?: string; message?: string; code?: string; constraint?: string; table?: string; stack?: string };
  const summary = {
    name: err?.name ?? typeof e,
    code: err?.code,
    constraint: err?.constraint,
    table: err?.table,
    message: redact(String(err?.message ?? e)).slice(0, 500),
    at: err?.stack ? redact(err.stack.split("\n").slice(1, 4).join(" | ")).slice(0, 400) : undefined,
  };
  console.error(`[lafta] ${context}`, JSON.stringify(summary));
}
