# LAFTA — الحالة الحالية والخطوة الجاية (Handoff)

آخر تحديث: 11 نوفمبر 2026. الملف ده كفاية لمتابعة الشغل من أي حساب من غير تاريخ المحادثات. اقرأ معاه `CLAUDE.md` بس. التقرير الكامل: `docs/reports/2026-11-11/LAFTA_FULL_PROJECT_HISTORY_AND_READINESS.md`.

## الحالة في سطرين

نسخة أولى شغالة محليًا لكل الأنظمة، ومعاها لوحة مستقلة لمالك منصة لفتة (عرض فقط). **READY FOR LOCAL DEMO · مش جاهزة لتجربة داخلية لسه · BLOCKED FOR REAL CUSTOMERS · NOT PRODUCTION READY.**

## الـPRs (كلها مفتوحة ومتراكبة؛ ادمج بالترتيب، Squash)

| PR | الفرع | رأس الفرع | المحتوى | CI |
|---|---|---|---|---|
| #31 | `fix/analytics-branch-scope-20261110` | `756fb7e` | التحليلات والملخصات حسب فروع المشاهد (D-REPORT-SCOPE-001) | ناجح |
| #32 | `audit/phase1-zero-cost-20261110` | `47b3591` | مفيش اتصال بخدمة مدفوعة من غير اعتماد | ناجح |
| #33 | `audit/phase2-erp-branch-scope-20261110` | `ad00596` | ثغرات الصلاحيات وتسريبات الفروع | ناجح |
| #34 | `audit/phase3-acceptance-demo-20261110` | `5bf20bf` | بيئة الديمو وجولة الأدوار | ناجح |
| #35 | `fix/p1-integrity-20261111` | `286180c` | مشاكل P1 الثلاثة + حماية الحجز المفوتر (migration 0026) | متخطّى عمدًا |
| #36 | `feat/platform-operator-console-20261111` | `cc416b3` | لوحة مالك المنصة وحسابها (migration 0027) + إصلاح جداول الموبايل | متخطّى عمدًا |
| #37 | `docs/full-history-20261111` | آخر commit في الفرع | التقرير التاريخي والمستندات | متخطّى عمدًا |

- `main` لسه عند `a4d253c` (PR #30). مفيش PR اتدمجت: الدمج قرارك. كل فرع فيه commits اللي قبله؛ بعد دمج واحدة، لو GitHub طلب تحديث اللي بعدها: `git merge origin/main` في الفرع (من غير force push). كلها متوجهة لـ`main` ومش محتاجة تغيير base.
- **ليه الـCI متخطّى على #35 إلى #37:** المستودع خاص ودقايق GitHub Actions محسوبة من حصة الحساب، وماقدرتش أتحقق من الحصة (Q-CI-01). الـcommits فيها `[skip ci]` والاختبارات اتشغّلت محليًا. لتشغيل الـCI: ادفع commit من غير العلامة أو اقفل وافتح الـPR.
- الفرع الافتراضي على GitHub اسمه `claude/project-thread-uoolzj` (قديم).

## آخر نتائج (محليًا، ويندوز، PostgreSQL محلي)

- `npm run typecheck`: ناجح. `npm run build`: ناجح.
- `npm test`: 41 ملف، **261 ناجح، 0 فاشل، 1 متخطّى** (`it.skipIf(!pdftotext)` في `tests/zero-cost-reading.test.ts`؛ الأداة مش متسطّبة على الجهاز).
- `npm run acceptance:check` على نسخة مبنية: **777 ناجح، 0 فاشل**.
- الواجهة بمحاكاة Edge المحلي (موبايل 390×844 وديسكتوب 1280×800): 46 عرض، 0 مشكلة. النتائج في `docs/reports/2026-11-11/`.
- الاختبارات محتاجة `ADMIN_DATABASE_URL` من `.env.local` في البيئة.

## القرارات

CONFIRMED: D-ORG-001..053، D-COST-001/002/003، D-UX-ADAPT-001، D-REPORT-SCOPE-001، D-FIX-P1-001، D-BOOK-GUARD-001، D-PLATFORM-CONSOLE-001. DEFERRED بقرار المؤسس: G-01..G-04 وكل الخدمات المدفوعة والإنتاج والأدوار المخصصة. الافتراضات الآمنة المتنفذة (PROPOSED) وأسئلتها في آخر سجل القرارات و`LAFTA_OPEN_QUESTIONS.md` (Q-STORE-02، Q-PLAT-01، Q-CI-01، Q-IDEM-01، Q-BOOK-01، Q-PAY-01، Q-STORE-01، Q-UX-02).

## الديمو ولوحة المنصة

```bash
npm run acceptance:setup       # القاعدة lafta_acceptance_demo موجودة؛ التشغيل تاني بيكتب كلمات سر جديدة بس
npm run acceptance:start       # http://localhost:3000  (الشركات: /login · مالك المنصة: /platform/login)
npm run acceptance:check       # جولة الأدوار في terminal تاني
npm run acceptance:passwords   # كلمات سر جديدة لكل الحسابات
npx tsx scripts/platform-operator.ts grant|revoke|list <email>   # بـOWNER_DATABASE_URL
```

- أسماء المستخدمين في التقرير الكامل (القسم 4). كلمات السر في `.lafta-demo/ACCEPTANCE_ACCOUNTS.md` (غير متتبَّع في Git).
- مالك المنصة في الديمو: `operator@platform.lafta-demo.example.com`.
- لو `next dev` شغال في نفس الفولدر وقّفه الأول، أو شغّل نسخة مبنية على منفذ تاني (README).
- `lafta_demo_shop` و`lafta` ماتلمسوش.

## المتبقي بالأولوية

**P0 (قرارك)**
1. دمج #31 إلى #37.
2. اعتماد المحاسب (شجرة الحسابات، الضريبة، القيود التلقائية)، سياسة المرتجعات (Q-ERP-01/07)، تسوية الحجز المفوتر (Q-BOOK-01).
3. مراجعة قانونية (خصوصية، شروط، احتفاظ).

**P1**
4. تجربتك اليدوية على الديمو + موبايل حقيقي + الطباعة ورفع فاتورة (NOT TESTED).
5. مدة انتهاء الطلبات غير المؤكدة وأرقام الحدود (Q-STORE-02).

**P2 (كود واضح)**
6. مراجع التشغيل من نفس الفرع (`createTask`, `startInspection`, `reportIncident`, `requestPart`).
7. رجوع رسايل `sending` القديمة لـ`pending` في `runOrgJobs`.
8. إخفاء نموذج «اعمل كشف الشهر» عن محدود الفروع.
9. قرار Q-IDEM-01: هل الـAPI يلزم بمفتاح عدم التكرار.

**DEFERRED / BLOCKED — REQUIRES PAID SERVICE APPROVAL**
10. الدفع بالكارت، واتساب، بريد حقيقي، SMS، دومين، استضافة ونسخ احتياطي ومراقبة.
11. G-01..G-04، الأدوار المخصصة، متجر لعدة فروع، مرتبات الفروع، قوائم مالية للفرع، إجراءات لوحة المنصة على الشركات.

## ممنوعات ثابتة

لا شغل على `main` مباشرة، لا `reset --hard`، لا force push، لا دمج تلقائي، لا لمس `lafta_demo_shop`، لا تفعيل خدمة مدفوعة ولا بدء استخدام قابل للفوترة، لا نشر، لا كلمات سر في Git، لا تحويل سؤال مفتوح لكود كأنه قرار.
