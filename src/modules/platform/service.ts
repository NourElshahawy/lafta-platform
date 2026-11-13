// The LAFTA platform operator's console: a read-only view of the platform as
// a whole for whoever runs LAFTA, separate from any company's dashboard.
//
// - Who is an operator is decided by the database (platform_operators, which
//   the app cannot read or write; see migration 0027). Company membership,
//   even as an owner, gives nothing here, and being an operator gives no
//   access to any company's data: an operator who is not a member of a
//   company is refused by withOrg like anyone else.
// - Everything shown comes from database functions that return counts and
//   company metadata only, and every view is written to the platform audit.
// - There are no actions on companies: no impersonation, no suspending or
//   deleting, no plan or payment changes, no switching a paid service on.
//   Those need decisions that are still open (Q-UX-02).
import type { Tx } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { paidServiceApproved, type PaidService } from "@/server/kernel/cost-policy";
import { hasSecretKey } from "@/server/kernel/secrets";
import { mailDriver, mailLeavesServer } from "@/modules/mail/outbox";
import { readerKind } from "@/modules/ai/providers";

export async function isPlatformOperator(tx: Tx): Promise<boolean> {
  const r = await tx.query<{ ok: boolean }>("SELECT app_is_platform_operator() AS ok");
  return r.rows[0]!.ok;
}

/** 403 for anyone who is not an active platform operator. Call inside withUser(user.id, ...). */
export async function requirePlatformOperator(tx: Tx): Promise<void> {
  if (!(await isPlatformOperator(tx))) throw new AppError(403, "forbidden", "platform operator only");
}

export interface PlatformCompany {
  id: string; name: string; activity: string; createdAt: string;
  plan: string | null; planStatus: string | null; trialEndsAt: string | null; periodEnd: string | null;
  branches: number; members: number; invited: number; suspended: number; productsOff: string[];
  storePublished: boolean; sitePublished: boolean; listed: boolean;
  actions30d: number; lastActionAt: string | null; readingsThisMonth: number;
}

export interface PlatformSnapshot {
  totals: { companies: number; companiesNew30d: number; accounts: number; accountsNew30d: number; activeMembers: number; branches: number; openSessions: number; operators: number };
  companies: PlatformCompany[];
  queues: { whatsapp: Record<string, number>; mail: Record<string, number> };
  policyApprovals: { policy: string; allCompanies: boolean; version: string; recordedAt: string; revoked: boolean }[];
}

/** The platform at a glance. Refused for non-operators; the view is recorded. */
export async function platformSnapshot(tx: Tx, from: "page" | "api"): Promise<PlatformSnapshot> {
  await requirePlatformOperator(tx);
  const r = await tx.query<{ s: PlatformSnapshot }>("SELECT platform_snapshot() AS s");
  await tx.query("SELECT platform_log('console.view', $1::jsonb)", [JSON.stringify({ from })]);
  return r.rows[0]!.s;
}

export interface PlatformAuditRow { at: string; operator: string; action: string; detail: Record<string, unknown> }

export async function platformAudit(tx: Tx, limit = 50): Promise<PlatformAuditRow[]> {
  await requirePlatformOperator(tx);
  const r = await tx.query<{ at: Date; operator: string; action: string; detail: Record<string, unknown> }>(
    "SELECT at, operator, action, detail FROM platform_audit_recent($1)", [limit],
  );
  return r.rows.map((x) => ({ at: x.at.toISOString(), operator: x.operator, action: x.action, detail: x.detail }));
}

export interface ServiceState { key: string; nameAr: string; state: "off" | "on" | "local" | "not_built"; noteAr: string }

const PAID: { key: PaidService; nameAr: string; offAr: string }[] = [
  { key: "ai", nameAr: "قراءة الفواتير والملخصات بذكاء اصطناعي مدفوع", offAr: "مقفولة. القراءة محلية أو بالإيد، والملخص بقواعد ثابتة." },
  { key: "whatsapp", nameAr: "إرسال واتساب وتجربة ربطه", offAr: "مقفول. مفيش رسالة بتتبعت ولا اتصال بالمزوّد." },
  { key: "email", nameAr: "بريد حقيقي", offAr: "مقفول ومش مبني. البريد بيتكتب محليًا والروابط بتتنسخ بالإيد." },
  { key: "payments", nameAr: "بوابة دفع (Paymob)", offAr: "مقفولة. مفيش اتصال بالمزوّد، والدفع بالكارت مش مبني." },
];

/** What this server has switched on. Read from the server's own settings; nothing here calls an outside service. */
export async function serviceStates(tx: Tx): Promise<ServiceState[]> {
  await requirePlatformOperator(tx);
  const out: ServiceState[] = PAID.map((p) => paidServiceApproved(p.key)
    ? { key: p.key, nameAr: p.nameAr, state: "on" as const, noteAr: "معتمدة على السيرفر ده في LAFTA_PAID_SERVICES. ممكن تتحاسب عليها." }
    : { key: p.key, nameAr: p.nameAr, state: "off" as const, noteAr: p.offAr });
  const reader = await readerKind();
  out.push({ key: "reader", nameAr: "قراءة الفواتير", state: reader === "paid" ? "on" : "local",
    noteAr: reader === "local" ? "محلية (pdftotext / Tesseract) من غير تكلفة." : reader === "manual" ? "أدوات القراءة المحلية مش متسطّبة: الحقول بتتكتب بالإيد." : "مدفوعة." });
  out.push({ key: "mail", nameAr: "بريد الحسابات (استرجاع ودعوات)", state: mailLeavesServer() ? "on" : "local",
    noteAr: mailDriver() === "file" ? "بيتكتب ملفات محلية على السيرفر." : mailDriver() === "off" ? "بيتسجّل بس ومابيخرجش." : "خارج السيرفر." });
  out.push({ key: "secrets", nameAr: "تشفير مفاتيح ربط الشركات", state: hasSecretKey() ? "local" : "off",
    noteAr: hasSecretKey() ? "LAFTA_SECRET_KEY متظبط." : "LAFTA_SECRET_KEY مش متظبط: الشركات مش هتقدر تحفظ مفاتيح ربط." });
  out.push({ key: "cron", nameAr: "المهام المجدولة", state: (process.env.CRON_SECRET ?? "").length >= 16 ? "local" : "off",
    noteAr: (process.env.CRON_SECRET ?? "").length >= 16 ? "CRON_SECRET متظبط." : "CRON_SECRET مش متظبط: المهام بتشتغل بس لما حد يفتح لوحة شركته." });
  out.push({ key: "operator_actions", nameAr: "إجراءات على الشركات (إيقاف، حذف، تغيير باقة، دخول بدل مستخدم)", state: "not_built",
    noteAr: "مش مبنية. محتاجة قرار عن سياسة وصول لفتة لبيانات الشركات (Q-UX-02)." });
  return out;
}
