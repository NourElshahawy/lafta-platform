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
  if (err?.code === "23505") return conflict("duplicate", err.message ?? "duplicate");
  if (err?.code === "23514" || err?.code === "23000") return conflict("rejected", err.message ?? "rejected");
  return null;
}
