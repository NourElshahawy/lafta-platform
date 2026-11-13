// Decision D-COST-001 — Zero Additional Cost for Development.
//
// Any outside service that can charge money or use up credit is OFF unless the
// founder approved it and the server lists it in LAFTA_PAID_SERVICES (comma
// separated): "ai" (Claude reading and summaries), "whatsapp" (sending
// WhatsApp messages), "email" (sending real email through an outside mail
// service; until then account mail stays in the local outbox), "payments"
// (any call to a payment provider such as Paymob, including checking a saved
// key). Having an API key or a connected account is not approval on its own.
// Nothing falls back to a paid service automatically. Without approval the
// server makes no call at all to the service, not even a free "check" call.
export type PaidService = "ai" | "whatsapp" | "email" | "payments";

export function paidServiceApproved(service: PaidService, env: NodeJS.ProcessEnv = process.env): boolean {
  const list = (env.LAFTA_PAID_SERVICES ?? "").split(",").map((s) => s.trim().toLowerCase());
  return list.includes(service);
}
