// Arabic labels shared by the settings screens.

export const INTEGRATION_STATUS: Record<string, string> = { unverified: "لسه ماتجرّبش", connected: "شغال", failed: "فيه مشكلة" };

export const OUTBOX_STATUS: Record<string, string> = {
  pending: "مستني ميعاده", sending: "بيتبعت", sent: "اتبعت", failed: "ماوصلش", skipped: "اتلغى (مفيش ربط شغال)",
};

export const OUTBOX_KIND: Record<string, string> = { booking_reminder: "تذكير بحجز", order_update: "تحديث طلب" };

/** Why a check or a message failed, in words the owner can act on. */
export function providerError(code: string | null): string {
  if (!code) return "";
  if (code === "unreachable") return "ماقدرناش نوصل للخدمة. جرّب كمان شوية.";
  if (code === "bad_credentials") return "البيانات مش صح أو المفتاح انتهى. راجعها من حسابك عندهم.";
  if (code === "no_channel") return "مفيش ربط واتساب شغال وقت الإرسال.";
  if (code === "paid_service_off") return "إرسال واتساب متوقف لحد ما لفتة توافق على تكلفته (قرار عدم إضافة تكاليف).";
  if (code === "no_template") return "مفيش قالب رسالة متحدد.";
  if (/^(rejected|http)_\d+$/.test(code)) return `الخدمة رفضت الطلب (كود ${code.replace(/\D/g, "")}). راجع اسم القالب ورقم الواتساب.`;
  return "حصلت مشكلة.";
}
