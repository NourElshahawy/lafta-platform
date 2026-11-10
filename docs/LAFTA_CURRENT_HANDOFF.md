# LAFTA — الحالة الحالية والخطوة الجاية (Handoff)

آخر تحديث: 10 نوفمبر 2026. الملف ده كفاية لمتابعة الشغل من غير تاريخ المحادثات. اقرأ معاه `CLAUDE.md` بس.

## الحالة في سطرين

المنصة نسخة أولى شغالة محليًا لكل الأنظمة ما عدا لوحة مالك المنصة. **جاهزة للديمو المحلي، مش جاهزة لعملاء حقيقيين ولا للإنتاج.** التفاصيل: `docs/reports/2026-11-10/LAFTA_PLATFORM_AUDIT_AND_STATUS.md`.

## الـPRs (كلها مفتوحة ومتراكبة؛ ادمج بالترتيب)

| PR | الفرع | المحتوى | CI |
|---|---|---|---|
| #31 | `fix/analytics-branch-scope-20261110` | التحليلات والملخصات حسب فروع المشاهد (D-REPORT-SCOPE-001) | ناجح |
| #32 | `audit/phase1-zero-cost-20261110` | مفيش اتصال بخدمة مدفوعة من غير اعتماد + `docs/LAFTA_ZERO_COST_AUDIT.md` | ناجح |
| #33 | `audit/phase2-erp-branch-scope-20261110` | ثغرات الصلاحيات وتسريبات الفروع | ناجح |
| #34 | `audit/phase3-acceptance-demo-20261110` | بيئة الديمو، جولة الأدوار، الصفحات الممنوعة، المستندات | راجعه على GitHub |

- `main` لسه عند `a4d253c`. الدمج من جلسة Claude اترفض من إعدادات الصلاحيات، فالدمج عليك (Squash زي اللي قبله).
- كل فرع فيه commits اللي قبله. بعد دمج واحد، اللي بعده بيصغر لوحده. لو GitHub طلب تحديث الفرع: `git merge origin/main` في الفرع (من غير force push).
- الفرع الافتراضي على GitHub اسمه `claude/project-thread-uoolzj` (قديم). الـPRs متوجهة لـ`main`.

## آخر نتائج (محليًا، ويندوز، PostgreSQL محلي)

- `npm run typecheck`: ناجح.
- `npm test`: 39 ملف، 251 ناجح، 1 متخطّى، 0 فاشل. المتخطّى `it.skipIf(!pdftotext)` في `tests/zero-cost-reading.test.ts` لأن `pdftotext` مش متسطّب على الجهاز؛ بيشتغل في CI.
- `npm run build`: ناجح.
- `npm run acceptance:check` على نسخة مبنية: 757 فحص ناجح، 0 فاشل (16 حساب، 720 فتح صفحة، رفض الصلاحيات، شركة تانية، الخدمات المدفوعة، حجز، عميل محتمل، طلب متجر، بوابة عميل، تسجيل شركة جديدة).
- الاختبارات محتاجة `ADMIN_DATABASE_URL` من `.env.local` في البيئة (كلمة سر postgres المحلية مش الافتراضية).

## القرارات المعتمدة

D-ORG-001 إلى 053، D-COST-001/002/003، D-UX-ADAPT-001، D-REPORT-SCOPE-001. D-ORG-054 مفتوح. مفيش قرار جديد اتاخد في الفحص؛ الافتراضات الحذرة متسجلة في آخر `docs/product/LAFTA_DECISIONS_LOG.md` وأسئلتها في `LAFTA_OPEN_QUESTIONS.md` (Q-PAY-01, Q-STORE-01, Q-CRM-01, Q-BOOK-01, Q-ROLE-01, Q-COST-06, Q-OPS-01).

## الديمو

```bash
npm run acceptance:setup       # مرة واحدة؛ بيعمل lafta_acceptance_demo وبيكتب كلمات السر
npm run acceptance:start       # http://localhost:3000
npm run acceptance:check       # في terminal تاني
npm run acceptance:passwords   # كلمات سر جديدة
```

كلمات السر في `.lafta-demo/ACCEPTANCE_ACCOUNTS.md` (غير متتبَّع في Git). لو `next dev` شغال في نفس الفولدر، وقّفه الأول أو شغّل نسخة مبنية على منفذ تاني (التفاصيل في README). `lafta_demo_shop` و`lafta` ماتلمسوش.

## المتبقي بالأولوية

**P0 (قبل أي حد غيرك يستخدمها)**
1. دمج #31 إلى #34.
2. قرارك في الأسئلة اللي بتقفل الـMVP: G-01 إلى G-04 (أول عميل وأول منتج).

**P1 (كود واضح، من غير قرار جديد)**
3. `notify()` في `src/modules/notifications/service.ts` و`memberMayWork` / `listWorkers` في `src/modules/operations/service.ts`: يقروا `accessForMembership` بدل جداول الأدوار، عشان المنع والسماح الفردي يتحترموا.
4. `limitPublicForm` و`limitStoreOrder` في `src/server/kernel/rate-limit.ts`: سقف لكل متجر/موقع/إدراج مش مربوط بعنوان الزائر.
5. مفتاح عدم التكرار لـ`recordExpense` و`createAsset` و`transferStock` (نفس نمط `paySupplier`) مع `formKey` في النماذج.
6. مراجع التشغيل من نفس الفرع (`createTask`, `startInspection`, `reportIncident`, `requestPart`) و`taskHistory` يفحص فرع المهمة.
7. إخفاء نموذج «اعمل كشف الشهر» وأزرار الكشف عن محدود الفروع.
8. مراجعة بصرية على موبايل حقيقي لكل مساحة عمل.

**محتاج قرارك أو محاسب (BLOCKED)**
9. سياسة المرتجعات واعتمادها (Q-ERP-01/07): الترحيل مقفول.
10. إلغاء حجز عليه فاتورة (Q-BOOK-01).
11. المرتبات لكل فرع (Q-PAY-01)، التقارير المالية للفرع (Q-REPORT-04)، نسبة العملاء لفرع (Q-REPORT-01/02).
12. الأدوار المخصصة: أنهي أدوار الأول (Q-ROLE-01).
13. لوحة مالك المنصة (Q-UX-02).
14. اعتماد المحاسب لشجرة الحسابات والضريبة والقيود التلقائية؛ مراجعة قانونية للخصوصية والشروط.

**BLOCKED — REQUIRES PAID SERVICE APPROVAL**
15. الدفع بالكارت، إرسال واتساب، بريد حقيقي، SMS، دومين خاص، استضافة ونسخ احتياطي.

## ممنوعات ثابتة

لا شغل على `main` مباشرة، لا `reset --hard`، لا force push، لا لمس `lafta_demo_shop`، لا تفعيل خدمة مدفوعة، لا نشر، لا كلمات سر في Git، لا تحويل سؤال مفتوح لكود كأنه قرار.
