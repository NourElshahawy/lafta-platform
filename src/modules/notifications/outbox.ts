// Messages to customers and the background job that sends them.
//
// A message is written to the outbox first (once per booking, by a unique
// key) and sent afterwards, outside any transaction. A failed send is retried
// a few times and then marked failed; it never changes the booking itself.
//
// Sending WhatsApp messages costs money, so under decision D-COST-001 nothing
// is queued or sent unless LAFTA_PAID_SERVICES includes "whatsapp"; waiting
// messages are marked skipped with the reason "paid_service_off".
//
// The job runs per organization from /api/cron/run. The scheduler directory
// says which organizations are due; it holds ids and times only.
import { withVisitor, type Tx } from "@/server/kernel/db";
import { whatsappAccount, type WhatsAppAccount } from "@/modules/integrations/service";
import { ProviderError, whatsappSendTemplate, type Http } from "@/modules/integrations/providers";
import { paidServiceApproved } from "@/server/kernel/cost-policy";
import { logError } from "@/server/kernel/errors";

const MAX_ATTEMPTS = 3;

/** Egyptian mobile numbers in international form; anything that is not a mobile number is left out. */
export function toWhatsAppNumber(phone: string | null): string | null {
  const d = (phone ?? "").replace(/[^\d+]/g, "");
  if (/^01[0125]\d{8}$/.test(d)) return `+2${d}`;
  if (/^\+?201[0125]\d{8}$/.test(d)) return `+${d.replace(/^\+/, "")}`;
  if (/^\+\d{8,15}$/.test(d)) return d;
  return null;
}

/** Queues a reminder for each confirmed booking in the next 26 hours, sent about a day before. */
export async function queueBookingReminders(tx: Tx): Promise<number> {
  const org = await tx.query<{ name: string; timezone: string }>("SELECT name, timezone FROM organizations WHERE id = app_current_org()");
  const { name: orgName, timezone } = org.rows[0]!;
  const r = await tx.query<{ id: string; starts_at: Date; phone: string | null; customer: string; service: string }>(
    `SELECT b.id, b.starts_at, c.phone, c.name AS customer, s.name AS service
       FROM bookings b JOIN customers c ON c.id = b.customer_id JOIN services s ON s.id = b.service_id
      WHERE b.status = 'confirmed' AND b.starts_at BETWEEN now() + interval '1 hour' AND now() + interval '26 hours'
        AND NOT EXISTS (SELECT 1 FROM message_outbox o WHERE o.kind = 'booking_reminder' AND o.ref_id = b.id)`,
  );
  const fmt = new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: timezone });
  let n = 0;
  for (const b of r.rows) {
    const to = toWhatsAppNumber(b.phone);
    if (!to) continue;
    const res = await tx.query(
      `INSERT INTO message_outbox (org_id, channel, to_phone, kind, ref_id, params, send_after)
       VALUES (app_current_org(), 'whatsapp', $1, 'booking_reminder', $2, $3, greatest(now(), $4::timestamptz - interval '24 hours'))
       ON CONFLICT DO NOTHING`,
      [to, b.id, JSON.stringify([b.customer, b.service, fmt.format(b.starts_at), orgName]), b.starts_at],
    );
    n += res.rowCount ?? 0;
  }
  return n;
}

interface Claimed { id: string; to: string; kind: string; params: string[] }

async function claimDue(tx: Tx, limit: number): Promise<Claimed[]> {
  const r = await tx.query<{ id: string; to_phone: string; kind: string; params: string[] }>(
    `UPDATE message_outbox SET status = 'sending', attempts = attempts + 1
      WHERE id IN (SELECT id FROM message_outbox WHERE status = 'pending' AND send_after <= now()
                    ORDER BY send_after LIMIT $1 FOR UPDATE SKIP LOCKED)
      RETURNING id, to_phone, kind, params`,
    [limit],
  );
  return r.rows.map((x) => ({ id: x.id, to: x.to_phone, kind: x.kind, params: x.params }));
}

async function record(tx: Tx, id: string, result: { ok: true; providerId: string } | { ok: false; error: string; retry: boolean }): Promise<void> {
  if (result.ok) {
    await tx.query("UPDATE message_outbox SET status = 'sent', sent_at = now(), provider_message_id = $2, last_error = NULL WHERE id = $1", [id, result.providerId]);
    return;
  }
  await tx.query(
    `UPDATE message_outbox SET last_error = $2,
            status = CASE WHEN $3 AND attempts < $4 THEN 'pending' ELSE 'failed' END,
            send_after = now() + make_interval(mins => 5 * attempts)
      WHERE id = $1`,
    [id, result.error, result.retry, MAX_ATTEMPTS],
  );
}

export interface OrgRun { queued: number; sent: number; failed: number; skipped: number }

/** Runs one organization's background work: queue reminders, then send what is due. */
export async function runOrgJobs(orgId: string, http: Http = fetch, opts: { onlyIfDue?: boolean } = {}): Promise<OrgRun> {
  const prep = await withVisitor(async (tx, enter) => {
    await enter(orgId);
    const turn = await tx.query(
      "UPDATE scheduler_directory SET due_at = now() + interval '10 minutes' WHERE org_id = $1 AND (NOT $2 OR due_at <= now())",
      [orgId, opts.onlyIfDue ?? false],
    );
    if (!turn.rowCount) return null;
    const allowed = paidServiceApproved("whatsapp");
    const account = allowed ? await whatsappAccount(tx) : null;
    const active = !!account && account.connected;
    const queued = active && account.bookingReminders ? await queueBookingReminders(tx) : 0;
    let skipped = 0;
    if (!active) {
      // No working channel: say so on each waiting message instead of leaving it waiting forever.
      const s = await tx.query("UPDATE message_outbox SET status = 'skipped', last_error = $1 WHERE status = 'pending'",
        [allowed ? "no_channel" : "paid_service_off"]);
      skipped = s.rowCount ?? 0;
    }
    return { account: active ? account : null, queued, skipped, claimed: active ? await claimDue(tx, 25) : [] };
  });
  if (!prep) return { queued: 0, sent: 0, failed: 0, skipped: 0 };
  const results: { id: string; r: Parameters<typeof record>[2] }[] = [];
  for (const m of prep.claimed) results.push({ id: m.id, r: await sendOne(http, prep.account!, m) });
  if (results.length) {
    await withVisitor(async (tx, enter) => {
      await enter(orgId);
      for (const x of results) await record(tx, x.id, x.r);
    });
  }
  return {
    queued: prep.queued, skipped: prep.skipped,
    sent: results.filter((x) => x.r.ok).length, failed: results.filter((x) => !x.r.ok).length,
  };
}

async function sendOne(http: Http, a: WhatsAppAccount, m: Claimed): Promise<Parameters<typeof record>[2]> {
  if (m.kind !== "booking_reminder" || !a.reminderTemplate) return { ok: false, error: "no_template", retry: false };
  try {
    const providerId = await whatsappSendTemplate(http, {
      phoneNumberId: a.phoneNumberId, token: a.token, to: m.to, template: a.reminderTemplate, language: a.language, params: m.params,
    });
    return { ok: true, providerId };
  } catch (e) {
    if (!(e instanceof ProviderError)) return { ok: false, error: "internal", retry: true };
    // Wrong credentials or a rejected template will not fix themselves; a network problem might.
    return { ok: false, error: e.code, retry: e.code === "unreachable" || e.code.startsWith("http_5") };
  }
}

/** The scheduled job: every organization that is due, a few at a time. */
export async function runScheduler(http: Http = fetch, limit = 50): Promise<{ orgs: number } & OrgRun> {
  const due = await withVisitor((tx) =>
    tx.query<{ org_id: string }>("SELECT org_id FROM scheduler_directory WHERE due_at <= now() ORDER BY due_at LIMIT $1", [limit]));
  const total: OrgRun = { queued: 0, sent: 0, failed: 0, skipped: 0 };
  for (const { org_id } of due.rows) {
    try {
      const r = await runOrgJobs(org_id, http, { onlyIfDue: true });
      total.queued += r.queued; total.sent += r.sent; total.failed += r.failed; total.skipped += r.skipped;
    } catch (e) {
      logError(`scheduler: organization ${org_id} failed`, e);
    }
  }
  return { orgs: due.rows.length, ...total };
}

export interface OutboxView { id: string; to: string; kind: string; status: string; attempts: number; lastError: string | null; createdAt: string; sentAt: string | null }

export async function listOutbox(tx: Tx, limit = 30): Promise<OutboxView[]> {
  const r = await tx.query<{ id: string; to_phone: string; kind: string; status: string; attempts: number; last_error: string | null; created_at: Date; sent_at: Date | null }>(
    "SELECT id, to_phone, kind, status, attempts, last_error, created_at, sent_at FROM message_outbox ORDER BY created_at DESC LIMIT $1", [limit],
  );
  return r.rows.map((x) => ({
    id: x.id, to: x.to_phone, kind: x.kind, status: x.status, attempts: x.attempts, lastError: x.last_error,
    createdAt: x.created_at.toISOString(), sentAt: x.sent_at?.toISOString() ?? null,
  }));
}
