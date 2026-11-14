"use server";

// Form actions for the cash and bank screen: same service code as the API.
import { redirect } from "next/navigation";
import { withOrg } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { recordBankStatement, reviewBalanceException, updateFundsSettings } from "@/modules/treasury/service";
import { errorMessage, latinNumber, requireSession } from "../../lib";

const BACK = "/app/erp/treasury";
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

async function run(ok: string, fn: Parameters<typeof withOrg>[2]): Promise<never> {
  const { user, org } = await requireSession();
  let target: string;
  try {
    await withOrg(user.id, org.id, fn);
    target = `${BACK}?ok=${encodeURIComponent(ok)}`;
  } catch (e) {
    target = `${BACK}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

/** Pounds as typed, possibly negative (an overdrawn bank account), to piasters. */
function signedPiasters(v: string): number {
  const raw = latinNumber(v);
  const n = Number(raw);
  if (!raw || !Number.isFinite(n)) throw new AppError(400, "invalid", "اكتب الرصيد اللي في كشف البنك بالأرقام");
  return Math.round(n * 100);
}

export async function bankStatementAction(f: FormData) {
  await run("اتسجّل رصيد البنك الحقيقي. الدفاتر ماتغيّرتش.", (tx, ctx) =>
    recordBankStatement(tx, ctx, { statementDate: text(f, "statementDate"), balance: signedPiasters(text(f, "balance")), note: text(f, "note") || undefined }));
}

export async function reviewExceptionAction(f: FormData) {
  const decision = text(f, "decision") === "questioned" ? "questioned" : "accepted";
  await run(decision === "accepted" ? "اتسجّلت المراجعة: مقبول." : "اتسجّلت المراجعة: عليه ملاحظة.", (tx, ctx) =>
    reviewBalanceException(tx, ctx, text(f, "exceptionId"), { decision, note: text(f, "note") || undefined }));
}

export async function fundsSettingsAction(f: FormData) {
  await run("اتحفظت سياسة الصرف.", (tx, ctx) =>
    updateFundsSettings(tx, ctx, { overdrawPolicy: text(f, "overdrawPolicy") === "never" ? "never" : "with_permission" }));
}
