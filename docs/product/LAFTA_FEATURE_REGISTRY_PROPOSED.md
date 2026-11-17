> **Platform scope — 2026-11-13 (D-REORG-001 to D-REORG-003, D-SCOPE-001 to D-SCOPE-005).** Work priority: Booking and the ERP are ACTIVE; the shared core is ACTIVE as needed; everything else is DRAFT / DEFERRED for active work and stays in the long-term vision unless the founder retires it. The platform offers two systems, Booking and the ERP, with the shared core. Everything else is DEFERRED: kept in code, tables and tests, closed on the server for every company (`docs/drafts/DEFERRED_PRODUCTS.md`). "Working" below means evidence from the code and tests on the local machine. It does not mean release-ready, and merging into `main` is not that evidence (D-SCOPE-005).

| Feature ID | Feature / outcome | Product decision status | Implementation status | Evidence |
|---|---|---|---|---|
| F-SCOPE-001 | Booking: services, providers, bookings without conflicts, completion, invoice and payment | CONFIRMED in scope (D-SCOPE-001) | WORKING, first version (`partial`: resource booking, group booking and WhatsApp reminders are not built or are gated) | `tests/slice.test.ts`, `module-journeys`, `p1-integrity`, `two-systems`; acceptance 777/0 |
| F-SCOPE-002 | ERP: items and stock, purchases and suppliers, sales and the cashier, accounts and treasury, reports, payroll, manufacturing, assets | CONFIRMED in scope (D-SCOPE-001, D-ERP-SCOPE-001) | WORKING for the core paths; returns posting is off until the policy is approved; no e-invoicing (ETA); no full bank reconciliation | `tests/erp*.test.ts`, `solo-owner`, `returns`, `funds-protection`, `ledger`; browser `solo-owner.mjs` 40/40 |
| F-SCOPE-003 | Expenses and invoice reading inside the ERP (`/app/erp/expenses`), read locally with no paid service | CONFIRMED (D-SCOPE-002, D-COST-001..003) | WORKING; reading Arabic digits is weak, so a person always reviews | `tests/zero-cost-reading`, `ocr-quota-*`; browser `two-systems.mjs` |
| F-SCOPE-004 | A shared customers page for Booking and the ERP (list, search, add) | CONFIRMED (D-SCOPE-002) | WORKING, first version: no edit, merge, duplicate check or history (Q-CUST-02, Q-CUST-04) | `tests/two-systems.test.ts`; browser `two-systems.mjs` |
| F-SCOPE-005 | One list of offered systems; deferred systems closed on the server and shown as deferred | CONFIRMED (D-SCOPE-003) | WORKING | `tests/two-systems.test.ts` (11 tests); browser `two-systems.mjs` 40/40 |
| F-SCOPE-006 | CRM, operations, online store, website and portal, LAFTA directory, analytics workspace | DEFERRED (D-SCOPE-002) | Built earlier as first versions; closed now; their tests keep running with `LAFTA_ACTIVE_PRODUCTS=all` | `docs/drafts/DEFERRED_PRODUCTS.md` |
| F-SCOPE-007 | New visual identity for the site and the dashboard | CONFIRMED direction (D-DESIGN-001, D-REORG-003); exact tokens OPEN (Q-DESIGN-02) | First version: company app on `design/visual-identity-20261113`; public site on laftastudio `design/site-identity-two-systems-20261113`. Choices PROPOSED (Q-DESIGN-03) | `tests/design-system.test.tsx`; browser `scripts/browser/identity-shots.mjs` |

> **Current checkpoint — 2026-11-09:** The registry below remains a **PROPOSED candidate feature registry**. One cross-cutting policy was separately **CONFIRMED** by the founder as **D-COST-001**. It governs all domains, not an approval of any proposed feature. For its exact text see `LAFTA_ZERO_ADDITIONAL_COST_POLICY.md`. Older introductory wording below refers to the prior snapshot.

**Confirmed cross-cutting requirement:** `F-POL-COST-001` | No added paid API/SaaS during initial development; local AI/OCR, company-level quotas/duplicate prevention, manual fallback, paid integrations disabled until approval | **CONFIRMED (D-COST-001)** | All V1 domains | Specific technology, quota values, and production cost treatment remain OPEN.

**Confirmed requirement:** `F-POL-COST-002` | OCR quota accounting: one unit per completed reading per company; same-company duplicates, manual entry and engine failures are free; no double charge under concurrency | **CONFIRMED (D-COST-002)** | AI documents | Implemented with tests on 2026-11-09 (see `docs/reports/2026-11-09/LAFTA_OCR_QUOTA_D-COST-002_TEST_EVIDENCE.md`). Quota amounts remain OPEN; the reset period is decided by D-COST-003.

**Confirmed requirement:** `F-POL-COST-003` | OCR allowance renews on the 1st of each calendar month; no carry-over | **CONFIRMED (D-COST-003)** | AI documents, plan screen | Implemented with tests on 2026-11-09 (see `docs/reports/2026-11-09/LAFTA_OCR_RENEWAL_D-COST-003_TEST_EVIDENCE.md`). Time zone of the month line and quota amounts remain OPEN.

**Dashboard adaptation (2026-11-09, D-UX-ADAPT-001).** The principle is CONFIRMED; the exact widgets, order and look are not. The four rows below say how far the code goes, not that a product is complete.

| Feature ID | Feature / outcome | Product decision status | Implementation status | Notes |
|---|---|---|---|---|
| F-UX-ADAPT-001 | Company dashboard ranks relevant figures and actions from the company's activities, enabled products, the viewer's role and effective permissions, and the branches they may see | CONFIRMED (D-UX-ADAPT-001) | Built as a first version on 2026-11-09 (`src/modules/dashboard/adaptive.ts`, tests `tests/adaptive-dashboard.test.ts`). The ranking rules are code defaults, not approved | Activity never grants access, changes a plan, or switches a product on or off. Every number is still checked on the server for permission and branch |
| F-UX-ADAPT-002 | A separate workspace per product next to the company overview | CONFIRMED (D-UX-001 / D-ORG-003) | First version since PR #29 (`shell/workspace.tsx`). Not proof that each product is complete | The LAFTA operator console stays separate and unbuilt (Q-UX-02) |
| F-UX-ADAPT-003 | Later customization of the dashboard by the company or the user | CONFIRMED as a direction only; details OPEN, build DEFERRED | NOT BUILT | No drag and drop, saved layouts, widget catalogue or preference storage until a later decision (Q-UX-06) |
| F-UX-ADAPT-004 | Final visual design and exact content order per activity and role | PROPOSED / OPEN (Q-UX-03, Q-UX-05) | Prototype | The current screens are reviewable, not approved |

# LAFTA — Feature Registry | Discovery Expansion 6.0

**المرجع:** Product Blueprint + Proposed Decisions Pack.  
**الحالة:** لا يوجد تأكيد جديد بخلاف D-ORG-001..053. كل صفوف هذا الملف PROPOSED؛ الـMVP لم يُعتمد.  

| Feature ID | Capability / قرار مرجعي | Status | Candidate horizon | Key dependency / risk |
|---|---|---|---|---|
| F-D-ORG-054 | خفض تصنيف نسخة هوية محجوبة بصلاحية منفصلة؛ اعتماد مستقل إذا كانت عالية الخطورة أو فيها تضارب مصالح | PROPOSED | Foundation | لا يغير الأصل أو صلاحيات الاطلاع؛ عند غياب مُعتمد مستقل يبقى التصنيف الأعلى |
| F-D-ORG-055 | تصنيف الوثائق بناءً على نسخة محددة وأصلها وسياقها مع إظهار التصنيف الفعلي | PROPOSED | Foundation | النسخة المشتركة لا ترث صلاحية الوصول للأصل |
| F-D-ORG-056 | فئات حساسية أساسية لاحقة تشمل الأسرار الأمنية والبيانات المالية الحساسة والصحية حسب الاستخدام | PROPOSED | Later | القائمة مرشحة لا نهائية، ولا يلزم جمع هذه البيانات أصلًا |
| F-D-ORG-057 | تقدير الضرر المحتمل حسب قابلية التعرف ونوع الضرر وعدد المتأثرين ومدة التعرض والقدرة على الاستغلال | PROPOSED | Foundation | نقص الأدلة لا يتحول تلقائيًا إلى نفي الضرر |
| F-D-ORG-058 | صلاحية رؤية المستند منفصلة عن صلاحية إعادة التصنيف وإتاحة نسخة لطرف آخر | PROPOSED | Foundation | انخفاض التصنيف ليس تصريحًا بالنشر أو المشاركة |
| F-D-ORG-059 | طلب استعادة إدارة الشركة يمر بحالات محددة: Submitted / Evidence needed / In review / Awaiting independent approval / Resolved / Rejected | PROPOSED | Foundation | النزاعات المعلقة لا تمنح وصولًا تلقائيًا |
| F-D-ORG-060 | قضية النزاع تجمع مشاركات الأطراف مع مسارات إثبات منفصلة وقنوات مراسلة منفصلة | PROPOSED | Foundation | حق الرد لا يعني حق الاطلاع على مستندات الطرف الآخر |
| F-D-ORG-061 | سجل الأدلة يوثق المصدر والوقت والنسخة وحالة الاطلاع والتغيير والجهة المخوّلة | PROPOSED | Foundation | التصحيح لا يمحو السجل التاريخي؛ مراعاة حجب الأسرار |
| F-D-ORG-062 | إخطار الأطراف بالنزاع والقرارات وفق مبدأ أقل تفاصيل لازمة وباستثناءات السلامة والقانون | PROPOSED | Later | الإخطار لا يكشف دليل طرف آخر أو هوية مُبلّغ محمي |
| F-D-ORG-063 | سياسة احتفاظ وحذف قائمة على الغرض والنوع والالتزام القانوني مع فترة حفظ قابلة للمراجعة | PROPOSED | Foundation | طلبات الحذف وقت نزاع قانوني تحتاج فحص احتفاظ مشروع |
| F-D-ORG-064 | حقوق الوصول والتصحيح والاعتراض للبيانات الشخصية عبر مسار واضح يخضع لصلاحيات وهوية الطلب | PROPOSED | Later | يجب فحص القانون المختص قبل اعتماد مهل محددة |
| F-D-ORG-065 | حالات الفرع: Draft / Active / Paused / Archived مع منع حذف فرع عليه التزامات قائمة | PROPOSED | Foundation | الأرشفة لا تلغي الحجوزات القائمة ولا تنقلها |
| F-D-ORG-066 | حالات المنتج: Draft / Configuring / Live / Paused / Retired مع الفصل عن حالة الفروع | PROPOSED | Foundation | إيقاف المنتج لا يزيل سجلات المعاملات |
| F-D-ORG-067 | أنشطة الشركة تصنيف إداري لا يتيح قدرات المنتج تلقائيًا؛ تغييرها يعرض أثره قبل التأكيد | PROPOSED | Foundation | تغيير النشاط لا يحذف المنتجات أو الفروع |
| F-D-ORG-068 | الفرع قد يكون موقعًا فعليًا أو وحدة تشغيل عن بعد؛ عنوانه مطلوب فقط عند الحاجة | PROPOSED | Foundation | عدم اشتراط عنوان مادي لمنتج رقمي بالكامل |
| F-D-ORG-069 | تغيير اسم الشركة وهويتها البصرية مستقل عن تغيير المالك القانوني | PROPOSED | Foundation | إثبات الملكية القانوني يسلك مسارًا محميًا |
| F-D-ORG-070 | تعطيل ربط الفرع بمنتج يخضع لفحص الالتزامات والعملاء وتأثير البيانات قبل التنفيذ | PROPOSED | Foundation | لا حذف تلقائي للالتزامات بموجب D-ORG-011 |
| F-D-ORG-071 | قائمة تحقق جاهزية مخصصة لكل فئة منتج مع أسباب منع وعناصر تحذير منفصلة | PROPOSED | Foundation | التحذير لا يمنع النشر ما لم يكن شرطًا أساسيًا |
| F-D-ORG-072 | لوحة الشركة تعرض ملخصًا حسب ما المستخدم مصرح له رؤيته؛ لا تُظهر بيانات منتجات محظورة | PROPOSED | Foundation | التجميع عبر الفروع والمنتجات لا يوسّع نطاق الرؤية |
| F-D-ORG-073 | العمليات المالية الحساسة والبيانات المرتبطة بالنزاعات لها صلاحيات منفصلة عن دور المدير العام | PROPOSED | Foundation | اسم الدور لا يكفي كتصريح |
| F-D-ORG-074 | منح دور جديد يحتاج معاينة الصلاحيات الفعلية وتوثيق صاحب القرار | PROPOSED | Foundation | فصل صلاحية إدارة الصلاحيات عن تنفيذ العملية |
| F-D-ORG-075 | الصلاحيات المؤقتة تُمنح لمدة ونطاق محددين وتفقد أثرها بانتهاء التصريح | PROPOSED | Later | التجديد يحتاج تفويضًا جديدًا |
| F-D-ORG-076 | طلب تغيير ملكية الشركة عملية مستقلة عالية الحساسية مع إثباتات ومراجعة وتاريخ قرار | PROPOSED | Later | نزاع الملكية لا يُحسم بزر تعديل في الإعدادات |
| F-D-ORG-077 | اعتماد وصول الدعم إلى بيانات قضية واحدة فقط مع انتهاء تلقائي لنطاق المهمة وسجل اطلاع | PROPOSED | Foundation | لا صلاحيات تشغيل للشركة لمجرد امتلاك دور الدعم |
| F-D-ORG-078 | فصل التقييم الأمني عن الواقعة القانونية والالتزام بالإخطار وفق الولاية المعنية | PROPOSED | Foundation | الامتثال المصري والدولي مفتوح لمراجعة قانونية متخصصة |
| F-D-ORG-079 | عرض القيود المتداخلة كقائمة أسباب آمنة مع صاحب قرار مخوّل لكل قيد | PROPOSED | Foundation | رفع قيد لا يلغي قيود الحوادث الأخرى |
| F-D-ORG-080 | تحديد الحد الأدنى من حقول سجل التصريح الأمني: السبب، النطاق، البدء، المراجعة، الانتهاء، سلطة القرار | PROPOSED | Foundation | الزمن لا يُمدد ضمنيًا بعد Hard Expiry |
| F-D-ORG-081 | تمييز عملية الشكوى من طلب إعادة مراجعة القيد؛ لا تتوقف القيود بمجرد تقديم الشكوى | PROPOSED | Later | الطرف المتنازع لا يكتسب صلاحيات داخل الشركة |
| F-D-ORG-082 | تصنيف نتائج التحقيق قابل للإصدار بإصدارات تاريخية، لا استبدال صامت للنتيجة السابقة | PROPOSED | Foundation | إعادة الفتح تحتاج الصلاحية والاعتماد حسب الخطر |
| F-D-ORG-083 | مؤشرات تصعيد استثنائي موثّق تشمل تعرض الهوية أو التحكم الرئيسي لخطر مدعوم بأدلة | PROPOSED | Foundation | الادعاء غير المدعوم لا يكفي |
| F-D-ORG-084 | اتخاذ قرارات أمنية منفصلة عن قرار تشغيل الشركة ووضع مسار متابعة قابل للتنفيذ لمؤسس منفرد | PROPOSED | Foundation | لا نفترض وجود مُعتمد مستقل متاح دائمًا؛ الاستعادة الخطرة تتوقف عند غيابه |
| F-D-CORE-001 | الحساب البشري يمكنه الانضمام لعدة شركات بصفته عضوًا مستقلًا بكل شركة | PROPOSED | Foundation | لا انتقال تلقائي للصلاحيات بين الشركات |
| F-D-CORE-002 | دعوة الموظف تتطلب قبولًا وربطًا واضحًا بالشركة والنطاق والوظيفة | PROPOSED | Foundation | الدعوة المنتهية أو الملغاة لا تنشئ عضوية |
| F-D-CORE-003 | هوية العميل مشتركة على مستوى المنصة بشكل اختياري مع فصل موافقات الوصول لبياناته عند كل شركة | PROPOSED | Later | الشركة لا تطلع على نشاط العميل مع الشركات الأخرى |
| F-D-CORE-004 | المستخدم يملك طلب الوصول والتصحيح والحذف ضمن الحدود القانونية مع تصنيف بياناته | PROPOSED | Later | حذف المستخدم لا يمحو فواتير أو التزامات قانونية |
| F-D-CORE-005 | كل منظمة تملك حدود بيانات تشغيل مستقلة، والدعم يستعمل صلاحيات دعم منفصلة | PROPOSED | Foundation | الحساب في شركتين لا يدمج سجلاتهما |
| F-D-CORE-006 | المنصة تعلن جهة الاختصاص على كل إجراء: LAFTA / الشركة / المنتج / الفرع | PROPOSED | Foundation | لا سلطة خلفية صامتة عبر المستويات |
| F-D-CORE-007 | كل عملية حساسة تنتج أثر مراجعة يميّز الفاعل والأداة والوقت والموارد والتغيير | PROPOSED | Foundation | التسجيل لا يخزن أسرار المصادقة أو مستندات بلا ضرورة |
| F-D-CORE-008 | الملفات تملك مالكًا وغرضًا وتصنيفًا ونطاق وصول منفصلًا مع نسخ مشتقة | PROPOSED | Foundation | نقل الملف بين القضايا يحتاج فحص صلاحيات |
| F-D-CORE-009 | الإشعارات تعتمد أحداثًا وقنوات مفضلة مع مركز داخل المنصة وسجلات حالة التسليم | PROPOSED | Foundation | فشل الإرسال لا يلغي القرار الأمني ولا يعني وصوله للمستلم |
| F-D-CORE-010 | المهام الخلفية الخارجية تعود لحالات Pending/Done/Failed/Needs review مع معالجة للتكرار | PROPOSED | Foundation | لا تنفيذ مكرر لدفع أو حجز عند إعادة المحاولة |
| F-D-CORE-011 | إدارة ميزات الباقات وحدودها منفصلة عن الصلاحيات الأمنية | PROPOSED | Foundation | عدم دفع اشتراك لا يمنح وصولًا إضافيًا |
| F-D-CORE-012 | خروج الشركة أو إلغاء الاشتراك يتضمن تصديرًا مناسبًا واحتفاظًا قانونيًا وإيقافًا مرحليًا | PROPOSED | Later | لا إزالة بيانات التزامات قائمة بلا معالجة |
| F-D-CORE-013 | هوية العلامة التجارية للشركة والمنتج منفصلتان مع إعدادات نشر خاصة بكل منتج | PROPOSED | Later | علامة المنتج لا تعيد تعريف مالك الشركة |
| F-D-CORE-014 | تقارير الشركة تجمع فقط مصادر مفعلة ومصرحًا بها وتعرض حداثة البيانات | PROPOSED | Foundation | غياب مصدر يُعرض كنقص لا صفر مبيعات |
| F-D-CORE-015 | عند فشل اعتماد أو تكامل يُعرض وضع الخدمة المتأثر فقط مع مسار استرداد بشري | PROPOSED | Foundation | لا تحويل الفشل إلى إلغاء التزامات تلقائيًا |
| F-D-BOOK-001 | منتج الحجز يحدد نموذج المورد: فرد/غرفة/ملعب/خدمة/معدّة بحسب فئة المنتج | PROPOSED | Foundation | لا نفترض محركًا موحدًا لكل السيناريوهات في MVP |
| F-D-BOOK-002 | علاقة التوافر بالمورد والفرع والوقت وقواعد الإغلاق واضحة مع فحص تضارب الحجوزات | PROPOSED | Foundation | الحجز المتزامن لنفس السعة لا يُؤكد مرتين |
| F-D-BOOK-003 | حالات الحجز المقترحة: Draft/Requested/Held/Confirmed/Completed/Cancelled/No-show | PROPOSED | Foundation | أي حالة لا تعني وجود دفع إلا بتسجيل منفصل |
| F-D-BOOK-004 | الموظف والعميل يقدران إنشاء حجز حسب صلاحيات المنتج ونطاق الفرع | PROPOSED | Foundation | الموظف لا يحجز لفرع خارج نطاقه |
| F-D-BOOK-005 | تغيير أو إلغاء حجز مؤكد يخضع لسياسة منشورة وتأثير المدفوعات والإشعارات | PROPOSED | Foundation | لا إعادة جدولة تلقائية للالتزامات المتأثرة بالتعطل |
| F-D-BOOK-006 | القواعد الزمنية تفرق المنطقة الزمنية والمهل والتحضيرات وفترات الصيانة | PROPOSED | Foundation | التوقيت الصيفي والحجز عند تغير الساعة |
| F-D-BOOK-007 | الحجوزات متعددة الموارد أو المشاركين تحتاج نموذج سعة مستقل عن السعة البسيطة | PROPOSED | Later | قد تؤجل عن MVP البسيط |
| F-D-BOOK-008 | قائمة انتظار للحجوزات غير المتاحة بإذن العميل، دون تأكيد تلقائي غير مصرّح | PROPOSED | Later | إتاحة مورد لا تعني وعدًا بحجز مؤكد |
| F-D-BOOK-009 | عدم جاهزية فرع تمنع فقط حجوزات جديدة متأثرة وتدخل التزامات قديمة في مراجعة مخوّلة | PROPOSED | Foundation | لا إلغاء أو نقل أو استرداد تلقائي |
| F-D-BOOK-010 | قواعد الإتاحة والتسعير مستقلة عن الدفع وتدار بنطاق منتج/فرع | PROPOSED | Foundation | تغيير السعر لا يعيد تسعير حجز مؤكد بلا سياسة |
| F-D-BOOK-011 | واجهة العميل تبين حالة الحجز ووسيلة التواصل وخيارات الإلغاء المقبولة | PROPOSED | Foundation | عدم كشف حجوزات أشخاص آخرين |
| F-D-BOOK-012 | إشعار التأكيد والتغيير ينفصل عن إنشاء الحجز ويعرض فشل التسليم للموظف | PROPOSED | Foundation | فشل رسالة SMS لا يلغي الحجز المؤكد |
| F-D-COM-001 | الموقع والمتجر والحجز منتجات منظمة مستقلة ويمكن الربط بينها باختيار صريح | PROPOSED | Later | رابط متجر على الموقع لا يتيح مشاركة المخزون تلقائيًا |
| F-D-COM-002 | دورة حياة الطلب منفصلة عن حالة الدفع والشحن والفاتورة | PROPOSED | Later | نجاح الدفع لا يعني تسليم الطلب |
| F-D-COM-003 | المخزون مملوك لنطاق تشغيلي واضح ويُحجز عند نقطة محددة من الطلب | PROPOSED | Later | إلغاء الطلب لا يعيد مخزونًا مستخدمًا دون مراجعة |
| F-D-COM-004 | المرتجعات والاسترداد المالي عمليات مستقلة ذات موافقات وتاريخ | PROPOSED | Later | طلب إلغاء لا يصدر Refund تلقائيًا |
| F-D-COM-005 | الأسعار والضرائب والعروض لها مالك وسريان وتاريخ تغييرات | PROPOSED | Later | الفاتورة الصادرة لا تتغير رجعيًا |
| F-D-COM-006 | نطاق السلة والمتجر وإتمام الطلب قابل لتعدد الفروع حسب متطلبات المنتج | PROPOSED | Later | إغلاق فرع لا يغيّر التزامًا مؤكدًا بلا مراجعة |
| F-D-COM-007 | نشر الموقع والمتجر يتطلب فحص نطاق وحالة النشر وسياسات معلومات العملاء | PROPOSED | Later | نشر صفحة لا يعني تفعيل فرع في نظام الحجز |
| F-D-OPS-001 | المهمة التشغيلية تتبع الشركة أو الفرع أو المنتج مع مالك ومسؤول وموعد وحالة | PROPOSED | Later | قالب مهمة عام لا يمنح صلاحيات مالية |
| F-D-OPS-002 | قوائم التفتيش والتشغيل تُنشأ من قوالب قابلة للتخصيص حسب نشاط الشركة | PROPOSED | Later | نتائج التفتيش لا تعدل مخزونًا تلقائيًا |
| F-D-OPS-003 | المشكلات التشغيلية تُربط بمهمة أو مورد أو فرع ويمكن تصعيدها | PROPOSED | Later | بلاغ عن تعطل مورد لا يلغي الحجز تلقائيًا |
| F-D-OPS-004 | الصيانة قد تؤثر على إتاحة مورد لكن القرار يمر من قواعد الحجوزات | PROPOSED | Later | تغيير حالة أصل لا يعدل حجوزات سابقة تلقائيًا |
| F-D-OPS-005 | سجل الأصول والمستلزمات منفصل عن قيد المخزون المالي | PROPOSED | Later | تقرير صيانة لا ينشئ عملية مالية نهائية |
| F-D-OPS-006 | صور الإيصالات تُستخرج كمسودة قابلة للتحقق البشري قبل أي قيد مالي أو مخزني نهائي | PROPOSED | Later | لا posting تلقائي من ملف |
| F-D-OPS-007 | الاشتراكات والنفقات المتكررة تُرصد وتنبه دون خصم مالي تلقائي | PROPOSED | Later | لا ربط المصدر أو مزامنة معاملات دون موافقة |
| F-D-OPS-008 | الفواتير والمشتريات والمخزون والأصول لكل منها حالة ومالك وإذن تعديل منفصل | PROPOSED | Later | لا موازنة مخزون بفواتير دون تسوية مصرح بها |
| F-D-OPS-009 | فصل الاتصالات الداخلية عن رسائل العميل وتحديد حساسية محتواها | PROPOSED | Later | التعليقات الداخلية لا تظهر للعميل |
| F-D-PLAT-001 | الإطلاق يبدأ بشريحة استخدام ضيقة ومشكلة واضحة لا بكل مجالات المنصة مرة واحدة | PROPOSED | Foundation | اختيار القطاع والمنتج الأول ما زال OPEN |
| F-D-PLAT-002 | التدرج المبدئي: Core المنظمة والصلاحيات ثم منتج واحد ثم منتجات أخرى | PROPOSED | Foundation | لا تعهد بموعد إطلاق ثابت |
| F-D-PLAT-003 | ابدأ بعزل بيانات الشركات وبنموذج حوكمة صلاحيات متين قبل التوسع الوظيفي | PROPOSED | Foundation | تفاصيل الـtenant التقني غير محسومة |
| F-D-PLAT-004 | المنصة تدعم من حيث الرؤية نشرًا مشتركا وخيارًا مخصصًا للمؤسسات مع ضبط فصل البيانات | PROPOSED | Later | طرق النشر وتكاليفها قرار معماري لاحق |
| F-D-PLAT-005 | اعتماد مفاتيح تكامل وحسابات خدمة محدودة النطاق وقابلة للإبطال والتدقيق | PROPOSED | Later | مفاتيح واجهة لا تعني صلاحيات مستخدم كامل |
| F-D-PLAT-006 | التكاملات الخارجية غير حاسمة للوظائف الأساسية في البداية مع تصميم فشل آمن | PROPOSED | Foundation | تعطل المزود لا ينشئ عمليتين متعارضتين |
| F-D-PLAT-007 | سجل أحداث الأعمال يميز الحدث عن الإشعار وعن المعاملة المالية | PROPOSED | Later | تكرار الحدث لا يكرر التحصيل |
| F-D-PLAT-008 | المدفوعات الإلكترونية تُدار عبر مزود مرخّص مناسب ويُفصل نجاح التحصيل عن التسوية | PROPOSED | Later | لا اختيار مزود قبل التحقق من السوق والتنظيم |
| F-D-PLAT-009 | استخدام ذكاء اصطناعي كمساعد اقتراح وتصنيف فقط لا صاحب قرار نهائي مالي/قانوني | PROPOSED | Later | الإخراج الاحتمالي ليس إثباتًا أو اعتمادًا |
| F-D-PLAT-010 | تحديد أهداف قابلية الاستخدام وإتاحة الوصول والأداء لكل مسار إطلاق | PROPOSED | Foundation | الأرقام والمؤشرات لم تعتمد |
| F-D-PLAT-011 | الباقات والاشتراكات ترتبط بقيمة واضحة وحدود استخدام معلنة دون تقييد نزاهة البيانات | PROPOSED | Later | تعطل الاشتراك لا يلغي طلبات مؤكدة تلقائيًا |
| F-D-PLAT-012 | الحذف والتصدير والترحيل يتبعان سياسة بيانات تحمي حقوق المستخدم والتزامات الشركة | PROPOSED | Later | القانون والمواعيد الدقيقة لم يحسما |

## طريقة انتقال ميزة إلى اعتماد

1. اختيار هدف تجاري وفئة مستخدم وأولوية.
2. تحديد أحداث النجاح والفشل والحد الأدنى من البيانات.
3. موافقة المؤسس على كل حد نطاق مهم.
4. التحويل إلى CONFIRMED وتسجيل السبب ونسخة الوثيقة وتبعات القرار.
5. اختيار MVP منفصل عن الموافقة على الفكرة العامة.

**ملاحظة:** سجل الميزات التاريخي الذي يضم الخصائص المعتمدة والمفتوحة موجود داخل Product Blueprint الكامل. هذه نسخة مستقلة للمرشحات الجديدة فقط وليست بديلًا عنه.

---

## Implementation status by system (2026-11-10, platform audit)

Decision status and implementation status are separate. "Built" below never means "approved as MVP": the MVP is still not chosen (G-01 to G-04). The full table with what is missing, what needs the founder, the accountant or a lawyer, and how each system was tested is in `docs/reports/2026-11-10/LAFTA_PLATFORM_AUDIT_AND_STATUS.md`.

| System | Decision status | Implementation status |
|---|---|---|
| Sign-in, accounts, recovery, invitations | Foundation CONFIRMED; details PROPOSED | WORKING (mail is local only) |
| Companies and activities | CONFIRMED (D-ORG-001/002) | WORKING |
| Branches, members, roles, permissions, exceptions | CONFIRMED (D-ORG-004..022) | WORKING; custom roles NOT IMPLEMENTED |
| Adaptive company dashboard | CONFIRMED (D-UX-ADAPT-001); look OPEN | WORKING (first version) |
| ERP: stock, suppliers, purchasing | PROPOSED | WORKING |
| POS, shifts, receipts | PROPOSED | WORKING; offline NOT IMPLEMENTED |
| Sales, invoices, returns | PROPOSED | PARTIAL: returns posting BLOCKED (policy not approved) |
| Ledger, cash and bank | PROPOSED | WORKING as internal books; needs the accountant |
| CRM | PROPOSED | WORKING |
| Bookings | PROPOSED | WORKING for an appointment with a provider; resources and groups DEFERRED |
| Operations | PROPOSED | WORKING |
| Online store | PROPOSED | WORKING without online payment; card checkout BLOCKED — REQUIRES PAID SERVICE APPROVAL |
| Website builder and customer portal | PROPOSED | WORKING (first version) |
| Marketplace directory | PROPOSED | PARTIAL |
| Notifications | PROPOSED | PARTIAL: in-app only; WhatsApp BLOCKED — REQUIRES PAID SERVICE APPROVAL |
| Analytics and reports | CONFIRMED scope (D-REPORT-SCOPE-001) | WORKING; three figures BLOCKED for branch-limited viewers |
| Local document reading (OCR) | CONFIRMED (D-COST-001/002/003) | PARTIAL: accuracy gap; manual entry always available |
| Plans, quotas, products on/off | Plans PROPOSED; quota counting CONFIRMED | PARTIAL: no prices, no in-app payment |
| LAFTA platform-owner console | OPEN QUESTION (Q-UX-02) | NOT IMPLEMENTED |
| Desktop and mobile experience | OPEN (Q-UX-03) | PARTIAL: not reviewed by eye on a phone |

---

## Registry rows after the founder direction of 2026-11-11

Decision status and implementation status are separate columns. IDs were checked against this file and were not in use.

| Feature ID | Capability | Decision status | Implementation status | Notes |
|---|---|---|---|---|
| platform-operator-console | A console for whoever runs LAFTA, separate from the company dashboard | CONFIRMED for an internal, safe first version (D-PLATFORM-CONSOLE-001); scope beyond reading OPEN (Q-UX-02) | WORKING, read-only (`/platform`, migration 0027) | Counts and company metadata only; own authorization; audited; no company actions |
| notifications-effective-access | Notifications and task assignment follow effective access | CONFIRMED (D-FIX-P1-001, D-ORG-016/017) | WORKING | A sent notification hides when access is taken away; tasks are flagged, not moved |
| public-order-abuse-controls | A visitor cannot hold a store's stock with unconfirmed orders | CONFIRMED as a fix (D-FIX-P1-001); the numbers and the reservation policy PROPOSED / OPEN (Q-STORE-02) | WORKING | Per phone, per store and share-of-stock ceilings under one lock; address-independent rate ceilings |
| financial-operation-idempotency | One effect per idempotency key for expenses, asset purchases and stock transfers | CONFIRMED (D-FIX-P1-001) | WORKING (`operation_keys`, `once()`) | Payments, receipts, sales and returns already had their own keys |
| invoiced-booking-cancel-guard | An invoiced booking is not cancelled directly | CONFIRMED (D-BOOK-GUARD-001); settlement policy OPEN (Q-BOOK-01) | WORKING as a refusal; settlement NOT IMPLEMENTED | Service, API and database trigger; nothing is reversed |
| multi-branch-store-fulfillment-scope | Every stock effect of the online store belongs to one authorized branch | PROPOSED (careful default); allocation and split orders OPEN (Q-STORE-01) | PARTIAL: one store, one shipping warehouse; guarded | No automatic cross-branch sourcing exists |
| payroll-branch-privacy | Pay is visible only to explicit payroll authority | PROPOSED (careful default); allocation OPEN (Q-PAY-01) | WORKING for company-wide runs; per-branch payroll NOT IMPLEMENTED | Branch managers have no payroll permission |

## Added after the site and first-run work of 2026-11-11

Decision status and implementation status are separate columns. IDs were checked against this file and were not in use.

| Feature ID | Capability | Decision status | Implementation status | Notes |
|---|---|---|---|---|
| site-platform-entry | The LAFTA Studio site leads to the platform's sign-up and sign-in | CONFIRMED (D-SITE-ENTRY-001); public address DEFERRED (Q-SITE-04) | WORKING locally (laftastudio branch `feat/real-screens-showcase-20261111`, `NEXT_PUBLIC_PLATFORM_URL`) | Links only; the site never calls the platform. Without the address the site keeps its early-access button. `/platform/login` is not linked from the site |
| site-product-showcase | Real demo screenshots with numbered points, by kind of business | CONFIRMED as a requirement (D-SITE-SHOWCASE-001); the design PROPOSED (Q-SITE-01) | WORKING on the site branch | 50 screenshots, each labelled "from a demo" with its date and source; a real screenshot and a "working today" list on each of the ten system pages |
| site-task-journeys | Step-by-step examples: shop, salon, company owner | CONFIRMED as a requirement (D-SITE-SHOWCASE-001); the copy PROPOSED | WORKING on the site branch (`/industries/retail`, `/industries/clinics-salons`, `/start`) | Every step was really done in the demo; card payment, WhatsApp and tax invoices are stated as not available |
| site-claims-corrected | The site no longer claims card or wallet payment, an invoice issued by itself, a free plan or a 14-day trial | PROPOSED (Q-SITE-02); follows D-COST-001 and the deferral of pricing | WORKING on the site branch (`content/home.js`) | The planned copy on system pages is kept and headed as the plan (Q-SITE-03) |
| signup-activity-preselect | A link can preselect the main activity on sign-up; the page names the systems that come first | PROPOSED (follows D-ORG-002, D-UX-ADAPT-001) | WORKING (`/signup?activity=retail`) | A preselection and a hint only; unknown values are ignored |
| first-run-guide | Three optional first steps for a new company's owner | PROPOSED (Q-ONB-01) | WORKING (`src/modules/dashboard/onboarding.ts`, `tests/onboarding.test.tsx`) | Links only; no new permission; never shown to invited members |
| employee-first-run | A welcome or guide for an invited employee | NOT DECIDED (Q-ONB-01) | NOT IMPLEMENTED | An invited employee lands on the dashboard their role already gives |

## Added after the solo-owner and catalog work of 2026-11-12

Decision status and implementation status are separate columns. IDs were checked against this file and were not in use.

| Feature ID | Capability | Decision status | Implementation status | Notes |
|---|---|---|---|---|
| pos-owner-operated | The owner sells at the point of sale with their own account | CONFIRMED (D-POS-OWNER-001) | WORKING (`setupPointOfSale`, `tests/solo-owner.test.ts`, `scripts/browser/solo-owner.mjs`) | A register is a till, not a person; the actor is audited |
| pos-one-step-setup | One step makes the point of sale ready, creating the company's one place only when it has none | PROPOSED (Q-POS-01) | WORKING | No member, stock, price, cash or entry is created |
| pos-without-crm | Walk-in sales and an optional named customer with CRM and bookings off | CONFIRMED (D-POS-NOCRM-001); who may record a customer PROPOSED (Q-POS-02) | WORKING | No lead; one customer record shared by every product |
| pos-first-run-steps | The cashier and the ERP overview always name the next step: point of sale, first item, opening stock, start selling | CONFIRMED as a requirement (D-UX-BACKOFFICE-001); wording PROPOSED | WORKING | Honest empty states; no invented figures |
| erp-grouped-workspace | ERP sections under headings instead of a sideways tab row | CONFIRMED as a requirement (D-ERP-SCOPE-001, D-UX-BACKOFFICE-001); the grouping PROPOSED | WORKING (registry `groupAr`, `shell/workspace.tsx`) | Same routes and permissions |
| systems-catalog | The owner's full catalog with truthful states, first screen after sign-up | CONFIRMED (D-SYSTEMS-CATALOG-001); defaults PROPOSED (Q-SYS-01) | WORKING (`products/catalog.ts`, `/app/settings/systems`) | Employees do not get the catalog |
| systems-selection-record | The owner's choice recorded per product and audited | CONFIRMED (D-SYSTEMS-CATALOG-001) | WORKING (`saveSystemsSelection`) | Reuses `product_directory`; no migration |
| backoffice-look | A neutral working look for the company app | CONFIRMED as a direction (D-UX-BACKOFFICE-001); final design OPEN (Q-UX-03) | WORKING as a prototype | Public pages unchanged |
| pos-offline, e-invoicing, custom-roles | Shown in the catalog as planned | DEFERRED / not built | NOT IMPLEMENTED | Listed so the owner is not misled |

## ERP phase 2, accepted 2026-11-16 (D-P2-ACCEPT-001)

| Feature ID | Capability | Decision status | Implementation status | Notes |
|---|---|---|---|---|
| erp-credit-sale | A cashier sale on credit, with an optional first payment and due date | CONFIRMED (phase 2 acceptance); defaults PROPOSED (Q-P2-ROLE-01, Q-P2-DUE-01) | ACCEPTED (Codex PASS on `891d814`) | `sale.credit` and `payment.collect` separate |
| erp-receipts | One receipt over several invoices of a customer in one branch | CONFIRMED | ACCEPTED | Suggested order only a suggestion |
| erp-customer-credit | Purchase credit kept with the customer's agreement and used on a sale | CONFIRMED | ACCEPTED | Never paid out in cash |
| erp-approvals | A manager's approval of one operation | CONFIRMED; who and how long PROPOSED (Q-P2-APPROVER-01, Q-P2-APPROVAL-TTL-01) | ACCEPTED | Bound to every priced line |
| erp-returns-debt | Returns settle debt first; money back the way it came | CONFIRMED; legal gate OPEN (Q-P2-RETURN-LEGAL-01) | ACCEPTED, posting closed until the policy is approved | Card refunds refused |
| erp-reversal-adjustment | Receipt reversal and invoice cancel/correction | CONFIRMED; accounts OPEN (Q-P2-ADJUST-ACCOUNT-01) | ACCEPTED | Owner only by default |
| erp-sale-drafts | Saved cashier sale drafts | CONFIRMED (D-P2-DRAFT-CAP-001, D-P2-DRAFT-TILL-001) | ACCEPTED | Not a sale; no stock held |
| erp-documents | Internal documents with logo, branch and fixed discount | CONFIRMED; tax invoice OPEN (Q-P2-TAX-01) | ACCEPTED | Not an ETA e-invoice |
| erp-money-consistency | Commit-time checks of every money document and the report of old rows | CONFIRMED | ACCEPTED | Old rows listed, never changed |
| platform-access-decision-point | One decision point per transaction for operations and changes of access | CONFIRMED (phase 2 acceptance); wait limit PROPOSED (Q-ACCESS-WAIT-01) | ACCEPTED | `kernel/authorize.ts`, migrations 0047–0048 |
| erp-bank-recon, erp-card-refund, erp-offline, erp-eta | Bank reconciliation, card refunds, offline branches, ETA | DEFERRED / production gates | NOT IMPLEMENTED | Listed so nobody takes them as built |

## ERP phase 3, wave 1 (built 2026-11-17, waiting for review)

| Feature ID | Capability | Decision status | Implementation status | Notes |
|---|---|---|---|---|
| erp-import-master-data | Items, customers and suppliers from CSV/XLSX: map, check, review, approve, partial import, report, correction by a new file | CONFIRMED (P3-DATA-IMPORT-001..006) | BUILT, not reviewed | `/app/erp/import`; no stock, balance or ledger |
| erp-item-barcodes | Several barcodes per item, each one item's in the company, each with its unit label | CONFIRMED (P3-DATA-IMPORT-007); unit semantics OPEN (Q-P3-UNIT-01) | BUILT (data and item page) | Not used by the cashier yet |
| erp-import-wave2 | Opening quantities, customer and supplier debts | DEFERRED (P3-DATA-IMPORT-002) | NOT IMPLEMENTED | Separate acceptance |
| erp-import-legacy-adapters | Vendor-specific exports, backups, direct connections | DEFERRED | NOT IMPLEMENTED | |
