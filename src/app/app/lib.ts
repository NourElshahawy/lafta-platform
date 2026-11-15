// Shared helpers for the signed-in screens under /app.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { withUser } from "@/server/kernel/db";
import { currentUser } from "@/server/kernel/http";
import { AppError } from "@/server/kernel/errors";
import { listMyOrganizations, type OrgSummary } from "@/modules/orgs/service";
import type { User } from "@/modules/identity/service";
import { isPlatformOperator } from "@/modules/platform/service";

/** Cookie holding the organization the person chose to work in. It is only a choice: membership is checked on every request. */
export const ORG_COOKIE = "lafta_org";

/** Cookie that carries a fresh invitation link to the team page once (2 minutes, that page only). */
export const INVITE_LINK_COOKIE = "lafta_invite_link";

/**
 * The signed-in user, the organization they are working in, and all their
 * organizations. The organization is the one they chose (cookie) when they
 * are still an active member of it, otherwise their first one.
 */
export async function requireSession(): Promise<{ user: User; org: OrgSummary; orgs: OrgSummary[] }> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const orgs = await withUser(user.id, (tx) => listMyOrganizations(tx, user.id));
  const chosen = (await cookies()).get(ORG_COOKIE)?.value;
  const org = orgs.find((o) => o.id === chosen) ?? orgs[0];
  // No company: a platform operator belongs on the platform console; anyone else signs in again.
  if (!org) redirect((await withUser(user.id, (tx) => isPlatformOperator(tx))) ? "/platform" : "/login");
  return { user, org, orgs };
}

/**
 * For a page's own data: the result, or null when the member is not allowed
 * (403), so the page can say so in place instead of ending in the error screen.
 * The service still refuses on its own; this only chooses what to show.
 */
export async function ifAllowed<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof AppError && e.status === 403) return null;
    throw e;
  }
}

const numberFmt = (fraction: number) =>
  new Intl.NumberFormat("ar-EG", { minimumFractionDigits: fraction, maximumFractionDigits: fraction });

/** Piasters to "١٬١٤٠ جنيه" (decimals only when there are piasters). */
export function money(piasters: number): string {
  const fraction = piasters % 100 === 0 ? 0 : 2;
  return `${numberFmt(fraction).format(piasters / 100)} جنيه`;
}

const qtyFmt = new Intl.NumberFormat("ar-EG", { minimumFractionDigits: 0, maximumFractionDigits: 3 });

/** A count or a quantity, with its decimals when it has them (٢٫٥), never rounded away. */
export function count(n: number): string {
  return qtyFmt.format(n);
}

/** "12:30" style time in the organization's time zone. */
export function clock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("ar-EG", { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(iso));
}

/**
 * A number as people type it: Arabic (٠-٩) and Persian (۰-۹) digits and the Arabic decimal mark (٫)
 * mean what they mean in Latin digits. «٢٣٫٥» is 23.5, never an empty value. A comma is left as it
 * is, so «1,250» is refused as not a number instead of being read as 1.25.
 */
export function latinNumber(v: FormDataEntryValue | string | null | undefined): string {
  return String(v ?? "").trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٬\s]/g, "")
    .replace(/٫/g, ".");
}

/** A whole or decimal number from a form; NaN when it is not a number (callers refuse NaN). An empty field is `empty`. */
export function formNumber(v: FormDataEntryValue | string | null | undefined, empty = 0): number {
  const raw = latinNumber(v);
  return raw === "" ? empty : Number(raw);
}

/** Pounds typed in a form ("150", "150.5" or "١٥٠٫٥") to piasters. */
export function poundsToPiasters(v: FormDataEntryValue | null): number {
  const raw = latinNumber(v);
  const n = raw === "" ? NaN : Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new AppError(400, "invalid", "المبلغ لازم يكون رقم موجب. اكتبه بالأرقام، مثال: 150 أو 150.5");
  return Math.round(n * 100);
}

/**
 * A quantity typed in a form, exactly as typed: never rounded, and never
 * replaced by 1 when it is empty or 0. Throws a clear message instead.
 * Decimals are kept as typed (2.5); whether the item accepts them is checked
 * by the service against the item's own setting.
 */
export function formQty(f: FormData, key: string, opts: { allowZero?: boolean; label?: string } = {}): number {
  const raw = latinNumber(f.get(key));
  const label = opts.label ?? "الكمية";
  if (raw === "") {
    if (opts.allowZero) return 0;
    throw new AppError(400, "bad_quantity", `${label} فاضية. اكتب رقم.`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new AppError(400, "bad_quantity", `${label} لازم تكون رقم.`);
  if (n < 0) throw new AppError(400, "bad_quantity", `${label} مينفعش تكون بالسالب.`);
  if (n === 0 && !opts.allowZero) throw new AppError(400, "bad_quantity", `${label} لازم تكون أكبر من صفر.`);
  return n;
}

/**
 * A date (YYYY-MM-DD) and a wall-clock time (HH:MM) in a time zone, as a UTC
 * ISO string. Works across daylight-saving changes by asking Intl for the
 * zone's offset at that moment.
 */
export function zonedToIso(date: string, time: string, timeZone: string): string {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const asUtc = Date.UTC(y!, mo! - 1, d!, h!, mi!);
  const offsetAt = (ms: number) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(new Date(ms));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute")) - ms;
  };
  const guess = asUtc - offsetAt(asUtc);
  return new Date(asUtc - offsetAt(guess)).toISOString();
}

/** A short Arabic message for an error thrown by a service. */
export function errorMessage(e: unknown): string {
  if (e instanceof ZodError) return "راجع البيانات اللي كتبتها.";
  if (e instanceof AppError) {
    switch (e.code) {
      case "slot_taken": return "مقدّم الخدمة عنده حجز تاني في نفس الوقت.";
      case "not_ready": return "الفرع ناقصه حاجة أساسية قبل ما يظهر للعملاء. شوف الجاهزية.";
      case "not_assigned": return "اربط الفرع بالمنتج الأول.";
      case "still_active": return "اخفي الفرع عن العملاء الأول قبل ما تشيل الربط.";
      case "branch_not_active": return "اعرض فرع الشحن للعملاء في المتجر الأول (الإعدادات ← الفروع في المنتجات).";
      case "store_unavailable": return "المتجر مش بياخد طلبات دلوقتي.";
      case "booking_invoiced": return "الحجز ده عليه فاتورة صادرة، فمينفعش يتلغي أو يتسجّل «ماجاش» مباشرةً. تسوية الفاتورة (إلغاء أو رد فلوس) محتاجة مراجعة المحاسب، وسياستها لسه ماتعتمدتش.";
      case "self_change": return "محدش يقدر يغيّر صلاحياته بنفسه.";
      case "last_admin": return "لازم يفضل في الشركة شخص واحد على الأقل بيدير الصلاحيات.";
      case "too_many_uploads": return "اترفع ملفات كتير النهارده. جرّب بكرة.";
      case "forbidden": return "مالكش صلاحية تعمل ده.";
      case "paid_service_off": return "الخدمة دي مقفولة على السيرفر لحد ما لفتة توافق على تكلفتها (قرار عدم إضافة تكاليف).";
      case "not_invited": return "الشخص ده مش مستني دعوة (حسابه شغال بالفعل).";
      case "invalid_link": return "الرابط ده مش شغال (اتستخدم أو مدته خلصت أو اتلغى).";
      case "policy_not_approved": return "ترحيل المرتجعات مقفول لحد ما اعتماد سياسة المرتجعات (من المؤسس والمحاسب) يتسجّل على مستوى منصة لفتة. امتلاك صلاحية إدارة الشركة مش كفاية.";
      case "rate_limited": return "محاولات كتير في وقت قصير. استنى شوية وجرّب تاني.";
      case "already_invoiced": return "الحجز ده عليه فاتورة بالفعل.";
      case "already_paid": return "الفاتورة دي اتدفعت بالكامل.";
      case "not_billable": return "الحجز الملغي أو اللي ماحضرش مايتعملوش فاتورة.";
      case "bad_transition": return "مينفعش تعمل الخطوة دي في الحالة الحالية.";
      case "insufficient_stock": return "الكمية المتاحة في المخزن مش كفاية. راجع الموجود في «المخزون»، أو أدخل رصيد المخزون لو لسه ماتدخلش.";
      case "reserved_stock": return "العدد أقل من الكمية المحجوزة لأوامر بيع.";
      case "nothing_to_bill": return "مفيش بضاعة مستلمة لسه ماتفوترتش.";
      case "duplicate_bill": return "فاتورة المورد دي متسجّلة قبل كده.";
      case "closed": return "ده اتقفل خلاص ومينفعش يتغيّر.";
      case "session_open": return "نقطة البيع دي عليها وردية مفتوحة بالفعل.";
      case "session_closed": return "الوردية دي اتقفلت.";
      case "draft_done": return "المسودة دي اتباعت أو اتمسحت قبل كده.";
      case "draft_expired": return "المسودة دي عدّى عليها أكتر من 24 ساعة ومابقتش متاحة. اعمل البيعة من جديد.";
      case "draft_changed": return "المسودة دي اتحفظت تاني من شباك تاني. افتحها من «مسوداتي» علشان تشوف آخر نسخة.";
      case "draft_too_many": return "عندك 20 مسودة محفوظة. كمّل أو امسح واحدة قبل ما تحفظ مسودة جديدة.";
      case "draft_other_branch": return "المسودة دي محفوظة في فرع تاني، وبتتباع في الفرع اللي اتحفظت فيه بس. مفيش بيع اتسجّل.";
      case "draft_other_till": return "المسودة دي محفوظة على نقطة بيع تانية، وبتتباع من نفس نقطة البيع اللي اتحفظت عليها. مفيش بيع اتسجّل.";
      case "reversal_needs_review": return "الإيصال ده مايتعكسش من هنا بأمان: يا إما الكاش دخل درج ورديته اتقفلت واتجردت، يا إما رصيد المشتريات اللي اتسجّل منه اتستخدم، يا إما اترد أو استُحق للعميل مبلغ على فاتورته بعد التحصيل ده. الحالة دي محتاجة مراجعة المحاسب وقيد يدوي معتمد.";
      case "already_reversed": return "الإيصال ده اتعكس قبل كده. العكس بيتعمل مرة واحدة.";
      case "adjust_not_supported": return "التصحيح من هنا متاح لفاتورة البيع الآجل من الكاشير بس. فواتير أوامر البيع والحجوزات لسه مش مدعومة.";
      case "adjust_has_returns": return "البيعة دي عليها مرتجع (مفتوح أو مترحّل). البضاعة اللي رجعت بتتعالج من المرتجع نفسه، مش من تصحيح الفاتورة.";
      case "adjust_cancelled": return "الفاتورة دي اتلغت قبل كده.";
      case "adjust_exists": return "الفاتورة دي اتصحّحت قيمتها قبل كده، فماينفعش تتلغي كفاتورة ماخرجتش بضاعتها. راجع المحاسب.";
      case "adjust_too_much": return "المبلغ أكبر من اللي باقي من قيمة الفاتورة بعد التصحيحات السابقة.";
      case "adjust_back_needed": return "العميل دفع قبل كده جزء من المبلغ اللي بيتصحّح، فلازم يرجعله: بنفس الطريقة اللي دفع بيها، أو يفضل رصيد مشتريات لو ده اختياره. الفاتورة ماتغيّرتش.";
      case "adjust_back_original_only": return "الفلوس بترجع للعميل بنفس الطريقة اللي اتقبضت بيها: اللي اتقبض كارت أو تحويل مابيرجعش كاش من الدرج، والعكس. الفاتورة ماتغيّرتش ومفيش فلوس اتحركت.";
      case "adjust_back_provider": return "جزء من المبلغ اللي هيرجع للعميل اتقبض بالكارت. رد الكارت بيتم من مزوّد الدفع وده مش متاح من هنا، فالتصحيح اترفض كله: مفيش قيد ولا فلوس ولا بضاعة اتحركت. لو العميل موافق، اختار إن المبلغ يفضل رصيد مشتريات، أو راجع المحاسب.";
      case "adjust_back_no_till": return "جزء من المبلغ اللي هيرجع للعميل اتقبض كاش برّه درج الكاشير، ومفيش درج يرجع منه. التصحيح اترفض كله ومفيش حاجة اتغيّرت. لو العميل موافق، اختار إن المبلغ يفضل رصيد مشتريات، أو راجع المحاسب.";
      case "transfer_ref_invalid": return "رقم التحويل فيه حروف أو رموز مش مقبولة: ممكن تكون حاجة مخفية (زي شرطة ناعمة أو مسافة مش عادية أو علامة اتجاه)، أو شرطة شكلها مختلف، أو حروف مش إنجليزي. اكتبه زي ما هو في إيصال البنك: حروف إنجليزي وأرقام، والمسموح كمان المسافة والرموز - / _ . : # بس. العملية اترفضت ومفيش حاجة اتغيّرت.";
      case "transfer_ref_used": return "رقم التحويل ده متسجّل قبل كده على رد أو تصحيح تاني. التحويل البنكي الواحد بيتسجّل حركة واحدة بس، فالعملية اترفضت ومفيش حاجة اتغيّرت. لو ده تحويل تاني اكتب رقمه هو. ولو تحويل واحد بيغطّي أكتر من مستند، ده لسه مش مدعوم: راجع المحاسب.";
      case "refund_back_original_only": return "الفلوس بترجع للعميل بنفس الطريقة اللي اتحصّلت بيها: اللي اتحصّل كارت أو تحويل مابيرجعش كاش من الدرج، والعكس. الرد ماتسجّلش ومفيش فلوس اتحركت.";
      case "refund_back_provider": return "جزء من المبلغ اللي هيرجع للعميل اتحصّل بالكارت. رد الكارت بيتم من مزوّد الدفع وده مش متاح من هنا، فالرد اترفض كله وماتسجّلش: مفيش قيد ولا فلوس اتحركت. لو العميل موافق، سجّل المبلغ رصيد مشتريات، أو راجع المحاسب.";
      case "refund_back_no_till": return "جزء من المبلغ اللي هيرجع للعميل اتحصّل كاش برّه درج الكاشير، ومفيش درج يرجع منه. الرد اترفض كله وماتسجّلش. لو العميل موافق، سجّل المبلغ رصيد مشتريات، أو راجع المحاسب.";
      case "refund_transfer_unconfirmed": return "جزء من المبلغ اللي هيرجع للعميل اتحصّل بتحويل، فبيرجع بتحويل. النظام مابيحوّلش فلوس والتسجيل هنا مش تحويل: حوّل للعميل من البنك الأول، وبعدين علّم على التأكيد واكتب رقم التحويل. الرد ماتسجّلش.";
      case "refund_needs_review": return "البيعة دي اترد منها فلوس قبل كده من غير ما يتسجّل رجعت من أنهي تحصيل، أو اللي اتحصّل مايغطّيش المبلغ. الرد محتاج المحاسب، ومفيش حاجة اتغيّرت.";
      case "adjust_transfer_unconfirmed": return "جزء من المبلغ اللي هيرجع للعميل اتقبض بتحويل، فبيرجع بتحويل. النظام مابيحوّلش فلوس: حوّل للعميل من البنك الأول، وبعدين علّم على التأكيد واكتب رقم التحويل. الفاتورة ماتغيّرتش.";
      case "adjust_needs_review": return "الفاتورة دي عليها تصحيح قديم رجّع فلوس من غير ما يتسجّل رجعت من أنهي تحصيل، فالتصحيح الجديد محتاج المحاسب. مفيش حاجة اتغيّرت.";
      case "return_after_adjustment": return "فاتورة البيعة دي اتصحّحت أو اتلغت من غير مرتجع، فالمرتجع عليها محتاج مراجعة المحاسب.";
      case "drawer_closed": return "الكاشير اللي اتباعت منه العملية دي مفيش عليه وردية مفتوحة، فمفيش درج تتصرف منه الفلوس. افتح وردية على نفس الكاشير الأول. الكاش بيرجع من الدرج اللي دخل فيه بس.";
      case "drawer_short": return "الدرج بتاع الكاشير ده مفيهوش المبلغ ده دلوقتي، حتى لو خزنة الشركة فيها. رد اللي الدرج يكفّيه دلوقتي، والباقي لما الدرج يبقى فيه.";
      case "rejected":
        if (e.message.includes("is closed")) return "الفترة المحاسبية دي مقفولة.";
        return "البيانات دي مرفوضة من قواعد الحسابات.";
      case "duplicate": return "ده متسجّل قبل كده.";
      case "bad_quantity":
        if (/[\u0600-\u06FF]/.test(e.message)) return e.message;
        if (e.message.includes("whole units only")) return "الصنف ده بيتباع ويتشال بالوحدة الكاملة بس (من غير كسور). لو بيتباع بالمتر مثلًا، فعّل الكسور في إعدادات الصنف.";
        if (e.message.includes("allows at most")) return `الصنف ده بيقبل كسور لحد ${e.message.match(/\d+/)?.[0] ?? ""} رقم عشري بس.`;
        if (e.message.includes("at most 3 decimals")) return "الكمية لحد 3 أرقام عشرية بس.";
        return "الكمية مش مظبوطة. اكتب رقم أكبر من صفر.";
      case "price_reason": return "اكتب سبب تغيير السعر (مثلًا: زيادة سعر المورد).";
      case "same_price": return "ده سعر الصنف الحالي بالفعل.";
      case "over_return": return "الكمية أكبر من اللي لسه ممكن يرجع من المستند ده (محسوب فيها المرتجعات المفتوحة).";
      case "posting_disabled": return "ترحيل المرتجعات متوقف لحد ما سياسة المرتجعات تتعتمد. المرتجع فاضل معتمد ومستني.";
      case "needs_inspection": return "فيه أصناف لسه محتاجة فحص. حدد لكل صنف: سليم ولا تالف، قبل الترحيل.";
      case "same_person": return "اللي اعتمد المرتجع مايصرفش فلوسه بنفسه. خلي حد تاني عنده صلاحية الصرف يسجّله.";
      case "not_returnable": return "المستند ده مايترجعش منه دلوقتي (أمر البيع لازم يتعمله فاتورة، وأمر الشراء لازم يكون اتستلم).";
      case "return_window": return "مدة المرتجع المسموحة عدّت.";
      case "reject_reason": return "اكتب سبب الرفض.";
      case "insufficient_funds": return "الدفعة دي أكبر من رصيد الخزنة أو البنك في الدفاتر. الصرف بالزيادة محتاج صلاحية «الصرف بأكتر من رصيد الخزنة أو البنك» (للمالك افتراضيًا)، أو إن الشركة تكون سامحة بيه.";
      case "review_same_person": return "اللي صرف بالزيادة مايراجعش نفسه. خلي المحاسب أو المالك يراجعها.";
      case "review_note": return "اكتب إيه المشكلة في الصرف ده.";
      case "decimals_in_use": return "فيه مخزون أو أوامر شراء للصنف ده بكسور أدق. مينفعش تقلل الكسور دلوقتي.";
      case "idempotency_conflict": return "العملية دي اتبعتت قبل كده ببيانات مختلفة. افتح الصفحة من جديد وابدأ عملية جديدة.";
      case "payroll_exists": return "الشهر ده عليه كشف رواتب بالفعل.";
      case "assignee_branch": return "الشخص ده مش بيشتغل في الفرع ده.";
      case "note_required": return "المهمة دي حساسة، اكتب عملت إيه قبل ما تقفلها.";
      case "incomplete": return "فيه بنود في الفحص لسه مااتجاوبتش. المدير بس يقدر يقفله بسبب.";
      case "parts_waiting": return "فيه قطع غيار متطلبة لسه ماتصرفتش من المخزن.";
      case "resolution_required": return "اكتب الحادثة اتحلت إزاي.";
      case "slug_taken": return "العنوان ده محجوز لحد تاني، اختار عنوان تاني.";
      case "home_unpublished": return "انشر الصفحة الرئيسية الأول، وبعدين انشر الموقع.";
      case "reason_required": return "اكتب سبب الإلغاء.";
      case "no_contact": return "ضيف رقم تليفون أو واتساب (أو انشر موقعك أو متجرك) قبل ما تظهر في الدليل.";
      case "bad_file": return "ارفع صورة (JPG أو PNG أو WEBP) أو ملف PDF.";
      case "too_large": return "الملف أكبر من 5 ميجا. صوّره بجودة أقل.";
      case "ai_unavailable": return "خدمة الذكاء الاصطناعي مش متاحة دلوقتي.";
      case "ai_busy": return "خدمة الذكاء الاصطناعي عليها ضغط، جرّب كمان دقيقة.";
      case "ai_unreadable": return "الذكاء الاصطناعي ماعرفش يقرا ده.";
      case "ai_refused": return "الذكاء الاصطناعي رفض الطلب ده.";
      case "secret_required": return "اكتب المفتاح السري (Token أو API Key) أول مرة.";
      case "template_required": return "اكتب اسم قالب رسالة التذكير المعتمد من واتساب.";
      case "no_secret_key": return "تخزين المفاتيح السرية مش متفعّل على السيرفر لسه (LAFTA_SECRET_KEY).";
      case "plan_limit": return "وصلت لحد باقتك. شوف صفحة الباقة عشان تكبّرها.";
      case "plan_expired": return "اشتراكك في لفتة خلص. كلّمنا عشان تكمّل.";
      case "bad_logo": return "اللوجو لازم يكون صورة PNG أو JPG أو WebP سليمة.";
      case "logo_too_big": return "اللوجو أكبر من 200 كيلوبايت. صغّر الصورة وجرّب تاني.";
      case "approval_not_needed": return "العملية دي من صلاحياتك: نفّذها على طول من غير طلب موافقة.";
      case "approval_pending": return "المدير لسه ماردّش على الطلب. العملية ماتنفّذتش.";
      case "approval_closed": return "الطلب ده اتقفل (اترفض، اتلغى أو اتنفّذ). العملية ماتنفّذتش تاني.";
      case "approval_expired": return "وقت الطلب أو الموافقة خلص. افتح العملية واطلب موافقة جديدة؛ مفيش حاجة اتسجّلت.";
      case "approval_stale": return "العملية اتغيّرت بعد الموافقة (بيانات أو سعر)، فالموافقة مابقتش صالحة. اطلب موافقة جديدة؛ مفيش حاجة اتسجّلت.";
      case "approval_revoked": return "اللي وافق مابقاش معاه الصلاحية دي. اطلب موافقة من مدير تاني؛ مفيش حاجة اتسجّلت.";
      case "approval_not_yours": return "الطلب ده بتاع حد تاني: اللي طلب الموافقة هو بس اللي ينفّذ العملية.";
      case "self_approval": return "محدش بيوافق على طلب نفسه. لازم مدير تاني يراجعه من حسابه.";
      case "approver_not_allowed": return "الموافقة دي مش من صلاحياتك في الفرع ده: لازم تكون مدير الكاشير ومعاك نفس الصلاحية المطلوبة.";
      case "reject_needs_reason": return "اكتب سبب الرفض علشان الكاشير يعرف يعدّل إيه.";
      case "credit_needs_consent": return "الزيادة مابتتسجّلش رصيد للعميل غير بموافقته دلوقتي. لو مش موافق، سجّل المبلغ المستحق بس ورجّعله الباقي.";
      case "excess_with_debt": return "رصيد المشتريات بيتسجّل بس بعد ما كل اللي على العميل يتسدّد. وزّع المبلغ على الفواتير الأول.";
      case "credit_use_not_allowed": return "استخدام رصيد العميل محتاج صلاحية تحصيل الفلوس. البيع ماتسجّلش: بيع من غير الرصيد، أو اطلب الصلاحية.";
      case "credit_not_enough": return "رصيد العميل أقل من المبلغ اللي كتبته (ممكن حد استخدمه دلوقتي). راجع الرصيد وجرّب تاني.";
      case "credit_more_than_sale": return "المبلغ اللي هيتخصم من رصيد العميل أكبر من البيعة نفسها.";
      case "allocation_mismatch": return "مجموع التوزيع على الفواتير مش مساوي للمبلغ. راجع الأرقام؛ التحصيل ماتسجّلش.";
      case "over_allocation": return "فيه فاتورة واخدة أكتر من الباقي عليها (ممكن حد تاني حصّل منها دلوقتي). الصفحة اتحدّثت بالأرقام الحالية؛ راجع التوزيع.";
      case "invoice_other_customer": return "فيه فاتورة في التوزيع مش بتاعة العميل ده. التحصيل ماتسجّلش.";
      case "receipt_one_branch": return "الإيصال الواحد لفواتير فرع واحد. حصّل كل فرع بإيصاله.";
      case "credit_not_allowed": return "مالكش صلاحية البيع بالآجل. البيع ماتسجّلش والأصناف زي ما هي: بيع كاش، أو اطلب الصلاحية من صاحب الشركة.";
      case "collect_not_allowed": return "مالكش صلاحية تحصيل الفلوس، فمينفعش تسجّل دفعة مع البيع الآجل. البيع ماتسجّلش: سيب «المدفوع دلوقتي» فاضي، أو اطلب الصلاحية.";
      case "credit_needs_customer": return "البيع بالآجل لازم يكون على عميل معروف. اختار العميل أو ضيفه من «عميل جديد».";
      case "credit_paid_in_full": return "المدفوع دلوقتي بيغطي البيعة كلها أو أكتر. لو العميل دافع كله اختار «كاش» أو «كارت»؛ الآجل للي فاضل عليه حاجة.";
      case "credit_nothing_owed": return "البيعة إجماليها صفر، فمفيش حاجة تتسجّل آجل.";
      case "bad_due_date": return "ميعاد السداد مينفعش يكون قبل النهاردة.";
      case "opening_exists": return "الصنف ده له رصيد في المخزن ده بالفعل. رصيد أول المدة بيتسجّل مرة واحدة للصنف؛ الزيادة بعد كده من الشراء أو الجرد.";
      case "vat_status_needed": return "قبل أول فاتورة: قول لنا المحل مسجّل في ضريبة القيمة المضافة ولا لأ (سؤال واحد، من صفحة البيع أو بيانات الشركة).";
      case "not_found": return "ده مش موجود.";
      case "invalid":
        if (e.message.includes("more than what is due")) return "المبلغ أكبر من المتبقي على الفاتورة.";
        if (e.message.includes("needs the price you bought it for")) return "اكتب سعر الشراء، لأنك كتبت كمية موجودة عندك: المخزون بيتسجّل بتكلفته.";
        if (e.message.includes("no stock place yet")) return "مفيش مخزن لسه تتسجّل فيه الكمية. ضيف الصنف من غير كمية، أو جهّز مكان البيع الأول.";
        if (e.message.includes("choose the stock place of the opening stock")) return "اختار المخزن اللي فيه الكمية الموجودة.";
        if (e.message.includes("registered or not registered")) return "اختار: مسجّل أو مش مسجّل.";
        if (e.message.includes("still due on this line")) return "الكمية أكبر من اللي لسه ماتستلمش.";
        if (e.message.includes("deductions are more than the pay")) return "الخصومات أكبر من المرتب لموظف في الكشف.";
        if (e.message.includes("must be a multiple of")) return "الكمية لازم تكون مضاعفات حجم الدفعة في الوصفة.";
        if (e.message.includes("future month")) return "مينفعش تقيّد إهلاك لشهر لسه ماجاش.";
        if (e.message.includes("home page cannot be deleted")) return "الصفحة الرئيسية مينفعش تتمسح.";
        if (e.message.includes("at least one section")) return "ضيف جزء واحد على الأقل قبل النشر.";
        if (e.message.includes("one way to pay")) return "لازم تفعّل طريقة دفع واحدة على الأقل.";
        if (e.message.includes("how to transfer")) return "اكتب تعليمات التحويل للزبون.";
        if (e.message.includes("sale price for this item")) return "حط سعر بيع للصنف ده الأول من صفحة الأصناف.";
        if (e.message.includes("delivery fee cannot be sold")) return "رسوم التوصيل مش منتج يتعرض.";
        if (e.message.includes("pick the day of the week")) return "اختار يوم الأسبوع.";
        if (e.message.includes("pick the day of the month")) return "اختار يوم الشهر.";
        if (e.message.includes("current checklist version")) return "استخدم آخر نسخة من قائمة الفحص.";
        if (e.message.includes("cost of the units found")) return "اكتب تكلفة الوحدة، لأن المخزن كان فاضي من الصنف ده.";
        if (e.message.includes("pick an expense account")) return "اختار نوع مصروف من القائمة.";
        if (e.message.includes("VAT is more than")) return "الضريبة أكبر من المبلغ قبل الضريبة.";
        if (e.message.includes("dated in the future")) return "مينفعش تسجّل مصروف بتاريخ لسه ماجاش.";
        return e.message.match(/[؀-ۿ]/) ? e.message : "راجع البيانات اللي كتبتها.";
      default: return "حصلت مشكلة، جرّب تاني.";
    }
  }
  return "حصلت مشكلة، جرّب تاني.";
}
