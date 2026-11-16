# LAFTA — الحالة الحالية والخطوة الجاية (Handoff)

آخر تحديث: 16 نوفمبر 2026. الملف ده كفاية لمتابعة الشغل من أي حساب من غير تاريخ المحادثات. اقرأ معاه `CLAUDE.md` بس. التقرير الكامل: `docs/reports/2026-11-11/LAFTA_FULL_PROJECT_HISTORY_AND_READINESS.md`.

## آخر جلسة (16 نوفمبر 2026): ERP المرحلة الثانية اتقبلت واتدمجت في `main`

- **الحكم:** Codex أصدر PASS على `891d814`، والمؤسس قبل المرحلة الثانية ووافق على الدمج (D-P2-ACCEPT-001).
- **الدمج:** fast-forward لـ`main`. نقطة الرجوع: الـtag `backup/main-before-phase2-20261116` على `4826418`، ونسخة bundle وdumps للقواعد في `D:\Projects\_lafta-backups61116-pre-phase2-merge` (برّه الـrepo).
- **المرحلة الثانية فيها:** البيع الآجل، والتحصيل على أكتر من فاتورة، ورصيد مشتريات العملاء، وموافقة المدير، والمرتجعات، وعكس الإيصال وتصحيح الفاتورة، والمسودات، وفحوص الفلوس عند الـCOMMIT، ونقطة القرار للصلاحيات. التفاصيل: `docs/architecture/LAFTA_ARCHITECTURE_MONEY_AND_ACCESS_CONSISTENCY.md` وأقسام المرحلة الثانية في سجل القرارات.
- **الترحيلات:** 0028 لحد 0048 اتضافوا، ومفيش ترحيل قديم اتغيّر. نسخة من بيانات Navalux (29 ترحيل) اترقّت لـ48 والفلوس ماتغيّرتش.
- **لسه مقفول:** الأنظمة المؤجلة، وكل خدمة مدفوعة، وبوابات الإنتاج (ETA والضرايب، الموافقة القانونية على المرتجعات، رد الكارت، مطابقة البنك، الأوفلاين، اعتماد المحاسب).
- **الجاي:** قايمة التنظيف مستنية موافقة المؤسس (Q-CLEANUP-01)، وتحديد شركة الـDemo للمرحلة التالتة (Q-DEMO-01). **المرحلة التالتة ماتبدأش من غير موافقة.**

## آخر جلسة (13 نوفمبر 2026): المنصة بنظامين، والباقي مؤجّل

**التقرير:** `docs/reports/2026-11-13/LAFTA_TWO_SYSTEMS_REPORT.md`.
**المعمار:** `docs/architecture/LAFTA_ARCHITECTURE_PLATFORM_OFFER.md`.
**المؤجّل:** `docs/drafts/DEFERRED_PRODUCTS.md`.

**اللي حصل قبلها:**
- #31 لحد #37 **اتدمجوا** على `main` بـmerge commit (`a70c3d9`).
- #38 خلّى الفرع الافتراضي `claude/project-thread-uoolzj` زي `main`.

**الفرع الجديد:** `revamp/two-systems-20261113` من `a70c3d9`.
- **دمج جواه** `feat/solo-owner-erp-20261111` (اللي تحته `feat/first-run-onboarding-20261111`) بموافقة المؤسس (`ab9b5cb`).

**القرار (D-SCOPE-001..005):**
- **المتاح:** الحجوزات وERP بس.
- **المؤجّل:** CRM والتشغيل والمتجر والموقع والبوابة والدليل والتحليلات، مقفولين على السيرفر لكل الشركات.
- `LAFTA_ACTIVE_PRODUCTS=all` بيفتح الكل، والاختبارات بتشتغل كده.
- اتعملت صفحة «العملاء» مشتركة.
- «المصروفات وقراءة الفواتير» بقت جوه ERP.

**اتصلّح:**
- منح الأدوار لما نظام مقفول (كانت موجودة على `main`).
- منتجات المتجر بفرع الشحن (أمان، Q-STORE-03).
- البحث عن العملاء من غير CRM.

**الفحص:**
- typecheck وbuild ناجحين.
- `npm test`: 44 ملف، 295 ناجح، 0 فاشل، 1 متخطّى.
- `acceptance:check` بـ`all`: 777/0.
- `solo-owner.mjs` بـ`all`: 40/40.
- `two-systems.mjs` في الوضع الافتراضي: 42/42.
- **انتبه:** حد التسجيل 5 في الساعة لكل قاعدة. لو السكربت وقف عند التسجيل، استنى الساعة أو استخدم قاعدة `lafta_acceptance_…` تانية.

**اختبار المتصفح للنظامين:**
1. شغّل التطبيق من غير `LAFTA_ACTIVE_PRODUCTS`، على قاعدة اسمها `lafta_acceptance_…`.
2. شغّل `PLATFORM_URL=http://localhost:<المنفذ> node scripts/browser/two-systems.mjs`.

**وصل بعدها (13 نوفمبر):**
- **الصورتين المرجعيتين** للهوية البصرية.
- **D-REORG-001..003:** اتسجّلوا في سجل القرارات.
- **الأسئلة الجديدة:** Q-REORG-01، Q-REORG-02، Q-DESIGN-02، Q-CI-03.

**المرحلة 4 (فرع `fix/pos-keeps-basket-20261113` فوق فرع النظامين):**
- الكاشير بقى يرجّع السلة بعد البيع المرفوض وبعد «ضيفه واختاره» (`src/app/app/erp/pos/basket.ts`).
- التقرير: `docs/reports/2026-11-13/LAFTA_PHASE4_POS_BASKET_REPORT.md`.

**المرحلة 3 (فرع `design/visual-identity-20261113` فوق فرع الكاشير):**
- **نظام تصميم موحّد** من صورتين المؤسس: `docs/design/`، و`src/app/design-system.css`، والأيقونات في `src/app/app/shell/icons.tsx`.
- **اتطبّق على:** القائمة الجانبية، والشريط اللي فوق، ولوحة الشركة، وصفحات ERP، والحالات، والدخول والتسجيل.
- **التقرير:** `docs/reports/2026-11-13/LAFTA_PHASE3_VISUAL_IDENTITY_REPORT.md`.
- **صور قبل وبعد:** `PLATFORM_URL=… node scripts/browser/identity-shots.mjs`.

**بعد كده (13 نوفمبر، آخر اليوم):**
- **PRs #39 و#40 و#41 اتدمجوا في الفرع الافتراضي** `claude/project-thread-uoolzj` (`c1df95c`)، **مش في `main`**. `main` لسه `a70c3d9`.
- **محتوى الفرع الافتراضي** هو بالظبط اللي اتختبر (نفس الـtree بتاع `ab2d592`).
- **الموقع:** PR #2 اتدمج في `main` بتاع `laftastudio` (`4940a84`).
- **المراجعات:**
  - `docs/reports/2026-11-13/LAFTA_FINAL_VISUAL_REVIEW.md`
  - `LAFTA_SITE_REMAINING_CONTENT.md`
  - `LAFTA_PR_DEPENDENCIES_AND_DEFAULT_BRANCH.md`

**الخطوة الجاية (المؤسس):**
1. PR من `claude/project-thread-uoolzj` لـ`main`، بـmerge commit، بعد ما CI ينجح.
2. تغيير الفرع الافتراضي لـ`main` من الإعدادات.
3. قرارات محتوى الموقع.

**بعدها:** التحقق من استقرار `main`.

**13 نوفمبر بالليل** (فرع `design/sidebar-darkmode-20261113` من `3a04728`):
- **اتعمل:**
  - الوضع الداكن، وزرار المظهر.
  - قائمة جانبية بتصغر، وبتعمل Scroll لوحدها، وتحتها جزء ثابت.
  - إصلاح سببين للسحب للجنب.
- **لسه:** اللوجو المعتمد ماوصلش الجهاز (Q-DESIGN-04).
- **التقارير:** `LAFTA_THEME_SIDEBAR_REPORT.md` و`LAFTA_GITHUB_VERCEL_STATUS.md`.
- **صور الوضعين:** `PLATFORM_URL=… node scripts/browser/theme-shots.mjs`.

**آخر الليل** (فرع `design/logo-scrollbar-20261113` فوق فرع الوضع الداكن):
- **اللوجو المعتمد (Pack V2):** PNG، والـfavicon، وأيقونة التطبيق.
- **شريط تمرير عام للصفحة** في الوضعين.
- **تنظيف الـWorkspace:** الأرشيف في `D:\Projects\_archive\lafta-2026-11-13\`، وفيه README.
- **التقرير:** `LAFTA_LOGO_SCROLLBAR_CLEANUP_REPORT.md`.
- **صور اللوجو والشريط:** `PLATFORM_URL=… node scripts/browser/brand-shots.mjs`.
- **محتوى الموقع الرسمي:** مايوعدش بحاجة مش مبنية. ده في `laftastudio`، فرع منفصل، ومن غير رفع لحد الموافقة.
- **الهوية البصرية:** أول ما الصورتين يوصلوا.

## جلسة 12 نوفمبر 2026: مالك لوحده يبيع، ERP أسهل، كتالوج الأنظمة

التقرير: `docs/reports/2026-11-12/LAFTA_SOLO_OWNER_ERP_REPORT.md`. المعمار: `docs/architecture/LAFTA_ARCHITECTURE_OWNER_POS_AND_CATALOG.md`.

- **فرع جديد:** `feat/solo-owner-erp-20261111` فوق `feat/first-run-onboarding-20261111` (اللي فوق #37). السلسلة: `main` ← #31…#37 ← Onboarding ← Solo owner. مفيش حاجة اتدمجت؛ `main` لسه `a4d253c`.
- **السبب الجذري للوقفة:** شركة من غير فرع = من غير مخزن، ونموذج إضافة نقطة البيع كان بيظهر بس لو فيه مخزن. مفيش صلاحية كانت ناقصة.
- **اتعمل:** «جهّز نقطة البيع» في خطوة (`setupPointOfSale`)، خطوات واضحة لحد أول بيع، إيصال بعد البيع على طول، عميل اختياري من غير CRM، أقسام ERP تحت عناوين بدل التبويبات الأفقية، نظرة عامة بـ4 أسئلة، كتالوج الأنظمة بعد التسجيل (`products/catalog.ts`)، وشكل محايد للوحة التشغيل. من غير migration ولا مكتبة جديدة.
- **القرارات:** CONFIRMED: D-POS-OWNER-001، D-POS-NOCRM-001، D-ERP-SCOPE-001، D-SYSTEMS-CATALOG-001، D-UX-BACKOFFICE-001، D-DELIVERY-001. اختيارات التنفيذ PROPOSED: Q-POS-01..03، Q-SYS-01، Q-SYS-02.
- **النتايج (محلي):** typecheck وbuild ناجحين؛ `npm test` 43 ملف، 284 ناجح، 0 فاشل، 1 متخطّى؛ المتصفح `scripts/browser/solo-owner.mjs` 40/40 على `lafta_acceptance_solo`؛ رحلة الموقع لحد أول بيع 56/56.
- **اختبار المتصفح:** شغّل التطبيق على قاعدة اسمها `lafta_acceptance_…` ثم `PLATFORM_URL=http://localhost:<المنفذ> node scripts/browser/solo-owner.mjs`. كل تشغيل بيسجّل شركة تجريبية (الحد 5 في الساعة).
- **لسه:** `npm run acceptance:check` على الفرع، موبايل حقيقي، الطباعة، ودفع فرع الموقع (محلي بس).

## آخر جلسة (11 نوفمبر 2026، مساءً): الموقع، التسجيل، خطوات البداية

التقرير الكامل: `docs/reports/2026-11-11/LAFTA_STUDIO_MERGE_UX_ONBOARDING_REPORT.md`. المعمار: `docs/architecture/LAFTA_ARCHITECTURE_SITE_ENTRY_ONBOARDING.md`.

- **الدمج ماتمش.** #31 إلى #37 اتراجعوا واتختبروا مجمّعين (`48eb43e`: 261 ناجح، 0 فاشل، 1 متخطّى، typecheck وbuild ناجحين) ومراجعة مستقلة قالت آمن. الدمج واقف لأن مفيش أداة GitHub على الجهاز. Squash بالترتيب بيتعارض من #34. الطرق اليدوية الثلاثة في التقرير، القسم 1 (Q-CI-02). `main` لسه `a4d253c`.
- **فرع جديد هنا:** `feat/first-run-onboarding-20261111` فوق `48eb43e`: اختيار النشاط من رابط `?activity=`، سطر الأنظمة المقترحة، دليل «أول 3 خطوات» لصاحب الشركة، علامة «مناسب لنشاطك»، رابط رجوع للموقع (`LAFTA_SITE_URL`). من غير migration. 275 ناجح، 0 فاشل، 1 متخطّى. **مقترح ومش مدموج** (Q-ONB-01).
- **فرع جديد في `laftastudio`:** `feat/real-screens-showcase-20261111` فوق `origin/main` (`eb7521a`، موقع المنصة بالعربي والإنجليزي): قسم لقطات حقيقية في الرئيسية مكان اللوحة المرسومة، «شغّال النهارده» في كل صفحة نظام، مثال من 4 خطوات في صفحتي المحلات والصالونات، صفحة `/start`، وأزرار التسجيل والدخول من `NEXT_PUBLIC_PLATFORM_URL` (من غيره بيفضل زر «سجّل اهتمامك»). اتصحّحت سطور الدفع بالكارت والفاتورة التلقائية والباقة المجانية وتجربة 14 يوم. **مقترح، مش مدموج، ومش مدفوع لـGitHub** (الدفع ممكن يعمل Preview على Vercel).
- **انتبه:** النسخة المحلية من `laftastudio` كانت متأخرة عن GitHub بـ4 commits. `main` المحلي لسه عند `dd2decd` (موقع الاستوديو القديم)؛ الصح هو `origin/main`. فيه فرع محلي `wip/showcase-on-archived-site-20261111` اتبنى بالغلط على النسخة القديمة: مش للدمج، وتقدر تمسحه.
- القرارات الجديدة CONFIRMED كمتطلبات تجربة: D-SITE-ENTRY-001، D-SITE-SHOWCASE-001، D-SITE-MOTION-001. التصميم نفسه PROPOSED.
- اختبار الرحلة في المتصفح: `laftastudio/site/tools/showcase/journey.mjs` (المنصة على 3100 والموقع على 3200).
- قاعدة الديمو فيها 6 شركات وهمية زيادة من الاختبار والتصوير (أسماؤها في التقرير، القسم 8). الرحلة الكاملة: 54 فحص ناجح، 0 فاشل.

**الخطوة الجاية:** تختار طريقة الدمج وتدمج، تقرر دفع فرع الموقع، تفتح الـPRين الجديدين وتراجع التصميم والنصوص، وبعدها `npm run acceptance:check` على فرع الـOnboarding.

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
