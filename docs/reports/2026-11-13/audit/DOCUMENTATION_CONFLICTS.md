# LAFTA — تعارضات التوثيق ومصدر الحقيقة (DOCUMENTATION_CONFLICTS)

**التاريخ:** 13 نوفمبر 2026 · **النوع:** مراجعة قراءة بس؛ **ماتغيّرش أي ملف في المستودع.** كل التعديلات المقترحة في القسم 7 مسودات، والنص بتاعها هنا بس.
**إزاي اتعمل:** وكيل مراجعة قرأ الملفات على `main` (`a70c3d9`) وعلى الفرع، وأنا راجعت بنفسي أهم النقط في الكود وGit قبل ما أعتمدها:
- **D-UX-001 مش معرّف في أي سجل**، ومتذكور 8 مرات (السجلين، سجل الميزات، 4 ملفات كود، migration 0024): **اتأكدت.**
- **السجلين متطابقين** ما عدا سطر البانر، و«Founder V1 Full-Scope Directive — 2026-11-07» اللي في `_FULL_V1` بس: **اتأكدت** (`git diff --no-index`: 14 سطر زيادة، سطر واحد مختلف).
- الفرع الافتراضي = `main` من غير أي ملف مختلف: **اتأكدت.**

## ⚠️ أهم نتيجة للمؤسس: نطاق أول إصدار

توجيه 7 نوفمبر (في `_FULL_V1` بس) بيقول إن **كل الأنظمة المسمّاة في V1**، وإن V2 للتعديلات مش لتأجيل مجالات، وإن D-PLAT-001/002 (البداية بشريحة ضيقة) «must not be used as the current release boundary». وفي نفس الوقت، قرار 11 نوفمبر بيقول إن **G-01..G-04 (أول عميل، أول منتج تجاري، الـMVP) DEFERRED**.

الاتنين مش متناقضين حرفيًا: التوجيه «scope directive, not approval of individual features». بس الملف اللي `CLAUDE.md` والسياق بيقولوا إنه المرجع (`LAFTA_DECISIONS_LOG.md`) **مافيهوش التوجيه أصلًا**. فأي حد يقرا المرجع بس هيفتكر إن نطاق V1 مفتوح.

**لذلك في سجل الميزات المقترح** خانة «MVP» مكتوب فيها: «داخل نطاق V1 بتوجيه 7 نوفمبر (في `_FULL_V1` بس)؛ الإطلاق التجاري والـMVP DEFERRED (G-01..G-04)». ده وصف للمكتوب، **مش** قرار.

**محتاج منك:** أي سجل هو المرجع، ولا نضيف التوجيه للتاني؟ (E-06 تحت)

---


## 1. خريطة مصدر الحقيقة (Source-of-truth map)

| الموضوع | الملف المرجعي (canonical) على main | ملفات تاريخية/متجاوزة لازم **تفضل** كتاريخ | ملفات بتكرر نفس الدور | التوصية |
|---|---|---|---|---|
| القرارات المعتمدة | **ملفين بيدّعوا نفس الدور:** `docs/product/LAFTA_DECISIONS_LOG.md` و`docs/product/LAFTA_DECISIONS_LOG_FULL_V1.md`. `CLAUDE.md` (سطر 7) بيذكر الاتنين، و`_FULL_V1` الأول. أما `LAFTA_PROJECT_CONTEXT_FULL_V1.md` (قسم "Source-of-truth precedence"، البند 1) و`LAFTA_PROJECT_CONTEXT.md` (§10) فبيقولوا إن `LAFTA_DECISIONS_LOG.md` هو المرجع | جوه السجل نفسه: 31 عنوان "Latest/Current authoritative checkpoint" بتاريخ 2026-11-07، وعناوين "(OPEN QUESTION)" لـ18 قرار D-ORG قبل عنوان "(FINAL APPROVAL)" بتاعهم | الملفين **متطابقين بالحرف** ما عدا حاجتين: سطر البانر الأول، وقسم "Founder V1 Full-Scope Directive — 2026-11-07" (13 سطر) اللي موجود في `_FULL_V1` بس (التفاصيل في §5) | نسيب الاتنين زي ما هم. نضيف ملاحظة في `CLAUDE.md` وفي البانر بتاع كل سجل تقول إنهم نسختين، وإيه الفرق بينهم. أي دمج للملفين أو اختيار ملف واحد يبقى **بعد موافقة المؤسس** |
| الأسئلة المفتوحة | `docs/product/LAFTA_OPEN_QUESTIONS.md` | جدول G-01..G-20 بتاريخ 2026-11-07، وصفوف Q اللي حالتها اتغيرت في ملاحظة 2026-11-11 بس (سطر 125) | `docs/reports/2026-11-09/LAFTA_DECISIONS_FOR_APPROVAL.md` (قائمة قديمة) و§7 في تقرير التاريخ 2026-11-11 | يفضل مرجع. نضيف تعليقات على حالة الصفوف (§7) |
| سجل الميزات | `docs/product/LAFTA_FEATURE_REGISTRY_PROPOSED.md`، وهو الملف الوحيد اللي فيه الـ86 صف المقترحة (F-D-*) | جدول "Implementation status by system (2026-11-10)" | الملف بيقول إن "سجل الميزات التاريخي" موجود جوه `LAFTA_PRODUCT_BLUEPRINT.md`، **والملف ده مش موجود في المستودع** | يفضل. نعلّم الصفوف اللي اتجاوزها اللي بعدها |
| سياق المشروع | **ملفين بيدّعوا نفس الدور:** `LAFTA_PROJECT_CONTEXT.md` بيقول عن نفسه "Canonical handoff context" (سطر 8)، و`LAFTA_PROJECT_CONTEXT_FULL_V1.md` بيقول عن نفسه "CURRENT CANONICAL SNAPSHOT" (سطر 15) | الاتنين فيهم الـbaseline الأصلي بتاع "Discovery paused / Do not write code". في `_FULL_V1` النص ده متعلّم صح "Historical ... (preserved)"، لكن في `PROJECT_CONTEXT.md` مش متعلّم جوه النص نفسه | `_FULL_V1` فيه Discovery 6.0/7.0 وتوجيه الـV1 الكامل ومافيهوش §10 (D-UX-ADAPT-001). و`PROJECT_CONTEXT.md` فيه §10 ومافيهوش 6.0/7.0. **الاتنين** مافيهمش D-REPORT-SCOPE-001 ولا قرارات 11 نوفمبر | الاتنين تاريخ مهم. الحالة الحالية الفعلية موجودة في الـhandoff والسجل. نضيف بانر "historical baseline; current state → handoff + decisions log". الدمج بعد موافقة المؤسس |
| الحالة الحالية / التسليم | `docs/LAFTA_CURRENT_HANDOFF.md` (و`CLAUDE.md` بيحيل له) | **stale**: آخر تحديث 11 نوفمبر (§2، S-01) | `docs/reports/2026-11-11/LAFTA_FULL_PROJECT_HISTORY_AND_READINESS.md` §6–§9، و`docs/reports/2026-11-10/LAFTA_PLATFORM_AUDIT_AND_STATUS.md` | يفضل مرجع، وتتضاف له نقطة تحديث بتاريخ 13 نوفمبر (E-01). التقارير تفضل أدلة تاريخية من غير تعديل |
| سياسة التكلفة | `docs/product/LAFTA_ZERO_ADDITIONAL_COST_POLICY.md` (نص D-COST-001)، ومعاه مدخلات D-COST-001/002/003 في السجل | قايمة "Explicitly still OPEN" في ملف السياسة (جزء منها اتحسم) | `docs/architecture/LAFTA_ARCHITECTURE_COST_GUARDRAILS.md`، و`docs/LAFTA_ZERO_COST_AUDIT.md` (جرد التكاملات، وده المرجع للحالة الفعلية في الكود)، و`CLAUDE.md` (القواعد اللي بتتنفذ في الكود) | تفضل كلها، ويتضاف تعليق على البنود اللي اتحسمت |
| معمار: الوصول والفروع | `docs/architecture/LAFTA_ARCHITECTURE_ACCESS_SCOPE.md` | — | `CLAUDE.md` (Engineering rules)، وREADME §Permissions | سليم ومتسق |
| معمار: اللوحة المتكيّفة | `docs/architecture/LAFTA_ARCHITECTURE_ADAPTIVE_DASHBOARD.md` | جملة "operator console ... is not built" | — | تعليق (E-12) |
| معمار: التكلفة | `docs/architecture/LAFTA_ARCHITECTURE_COST_GUARDRAILS.md` | جملة "counting rules OPEN" | ملف السياسة | تعليق (E-11) |
| معمار: مشغّل المنصة | `docs/architecture/LAFTA_ARCHITECTURE_PLATFORM_OPERATOR.md` | — | README §"The LAFTA platform operator console"، وتقرير التاريخ §3 | سليم |
| تعليمات الديمو | README §"Acceptance demo" + الـhandoff §"الديمو ولوحة المنصة" + `CLAUDE.md` (سطر 25) | README §"Demo company" (`db:seed-demo`، ديمو أقدم) | تقرير التاريخ §4 | متسقين، فيما عدا ملاحظتين في C-B6 وC-B7 |
| سياسة الـCI | `CLAUDE.md` سطر 29 (Q-CI-01) | — | `LAFTA_OPEN_QUESTIONS.md` (Q-CI-01)، و`LAFTA_ZERO_COST_AUDIT.md` (تحديث 11 نوفمبر)، والـhandoff سطر 22 | القاعدة تفضل زي ما هي. نسجّل استثناء 13 نوفمبر (E-02، E-03). **مش بنقترح تغيير السياسة** |
| G-01..G-04 (أول عميل / MVP) | `LAFTA_OPEN_QUESTIONS.md` (الجدول) + السجل، checkpoint 2026-11-11 «DEFERRED by the founder» | — | README سطر 3 بيذكر «أول شريحة للعيادات والصالونات» (C-B4) | وجود الموديولات **مش معناه** إن الـMVP اتعتمد. الكلام ده مكتوب صح في السجل وفي سجل الميزات (قسم 2026-11-10)، لكن مش في README |

**فين ملفين بيدّعوا نفس الدور بوضوح:**
1. `LAFTA_DECISIONS_LOG.md` و`LAFTA_DECISIONS_LOG_FULL_V1.md`.
2. `LAFTA_PROJECT_CONTEXT.md` و`LAFTA_PROJECT_CONTEXT_FULL_V1.md`.
3. بشكل أخف: الـhandoff وتقرير التاريخ 2026-11-11، في موضوع "الحالة الحالية". التقرير بيقول إن الـhandoff هو اللي فيه رؤوس الفروع.

**ملفات بيتشار لها ومش موجودة في المستودع على `a70c3d9`** (`git ls-files` ماطلعش أي نتيجة ليهم):
`LAFTA_PROPOSED_DECISIONS_PACK.md`، `LAFTA_PRODUCT_BLUEPRINT.md`، `LAFTA_ROADMAP_PROPOSED.md`، `LAFTA_SOURCE_REVIEW.md`، `LAFTA_FULL_PLATFORM_ANALYSIS_V1.md`، `LAFTA_V1_SCOPE_REGISTER.md`، `LAFTA_ERP_SCREENSHOT_REVIEW.md`، `LAFTA_V1_USER_JOURNEYS.md`، `LAFTA_V1_OPEN_GATES.md`، `LAFTA_DECISIONS_LOG_FULL_V1_REPLACE.md` (اسم غلط للملف `_FULL_V1`، في سطر 1 من `PROJECT_CONTEXT_FULL_V1`)، و`LAFTA_CLAUDE_ZERO_COST_HANDOFF_2026-11-09/REFERENCES/LAFTA_CODE_AUDIT_2026-11-09.md` (مصدر `GAP_REGISTER`). مكانهم الحقيقي **UNKNOWN**؛ غالبًا في مشروع ChatGPT أو في فولدر handoff برا المستودع.

---

## 2. معلومات قديمة (Stale information)

| # | الملف + المكان | المكتوب | الحقيقة دلوقتي | الدليل |
|---|---|---|---|---|
| S-01 | `docs/LAFTA_CURRENT_HANDOFF.md` سطر 3، و§"الـPRs" سطر 9–21 | «آخر تحديث: 11 نوفمبر»، «الـPRs كلها مفتوحة»، «`main` لسه عند `a4d253c`. مفيش PR اتدمجت» | `main` = `a70c3d9`، و#31–#37 كلهم جوه `main` (merge commit واحد لـ#37، مش Squash بالترتيب) | `git log a70c3d9` والـparents بتوعه |
| S-02 | نفس الملف، سطر 17–19 وسطر 22 | الـCI على #35–#37 «متخطّى عمدًا» | #37 اتشغّل عليه CI بطلب من المؤسس يوم 13 نوفمبر عن طريق `dc28d7f`، والنتيجة UNKNOWN. ودمج `main` غالبًا شغّل CI على push، ونتيجته UNKNOWN برضه | رسالة `dc28d7f`، و`ci.yml` (`push: branches: [main]`) |
| S-03 | نفس الملف، §"المتبقي بالأولوية" P0 بند 1 | «دمج #31 إلى #37» | اتعمل | `a70c3d9` |
| S-04 | نفس الملف، سطر 23 | الفرع الافتراضي `claude/project-thread-uoolzj` (قديم) | لسه صح، بس ناقصه إن #38 اتدمج والفرع ده بقى `1e92907` وفيه `main` | الحقائق المؤكدة فوق |
| S-05 | نفس الملف، §"آخر نتائج" | 41 ملف، 261 ناجح، 1 متخطّى | **لسه صح** على `a70c3d9` محليًا. ده مش stale، بس محتاج يتربط بالـcommit | تشغيل محلي على `a70c3d9` |
| S-06 | `docs/product/LAFTA_OPEN_QUESTIONS.md` سطر 5 | «Current: 53 CONFIRMED ... No further approval has been granted in this turn» | المعتمد على main 61 ID (§5) | السجل |
| S-07 | نفس الملف، Q-CI-01 (سطر 131)، عمود "What the code does" | «PRs #35 to #37 were pushed with `[skip ci]`» | الرأس الأخير لـ#37 (`dc28d7f`) مافيهوش العلامة، بطلب المؤسس | `dc28d7f` |
| S-08 | نفس الملف، صفوف Q-UX-02 (سطر 85)، Q-BOOK-01 (سطر 118)، Q-ROLE-01 (سطر 119)، G-01..G-04 (سطر 11–14) | Q-UX-02: «Not built»؛ Q-BOOK-01: «Allowed; the invoice ... stay»؛ Q-ROLE-01 وG-01..04: OPEN | لوحة المنصة شغالة read-only (D-PLATFORM-CONSOLE-001)؛ إلغاء الحجز المفوتر مرفوض (D-BOOK-GUARD-001)؛ Q-ROLE-01 وG-01..04 DEFERRED. ده مكتوب بس في ملاحظة سطر 125، مش في الصفوف نفسها | السجل، checkpoint 2026-11-11؛ migration `0026_p1_integrity.sql`؛ `0027_platform_operator.sql` |
| S-09 | `docs/LAFTA_ZERO_COST_AUDIT.md` سطر 3 وسطر 47 | «آخر تحديث: 10 نوفمبر» (والملف فيه قسم 11 نوفمبر)؛ «الـPRs #35 إلى #37 اترفعت بـ`[skip ci]`» | اتغيّر يوم 13 نوفمبر (`dc28d7f`)، والدمج في `main` مافيهوش العلامة | `dc28d7f`، `a70c3d9` |
| S-10 | `docs/LAFTA_ZERO_COST_AUDIT.md`، جدول التكاملات | الصف 16 قبل الصف 15 | ترتيب شكلي بس | — |
| S-11 | `README.md` سطر 164 (§"The app frame") | «The LAFTA platform-owner console is not part of this app and was not built.» | اتبنى ومعمول read-only. README نفسه شارحه في §"The LAFTA platform operator console" (سطر 334) | D-PLATFORM-CONSOLE-001، migration 0027 |
| S-12 | `README.md` سطر 274 (§ERP) | «Quantities are whole units for now. ... returns, credit notes and bank reconciliation are not built yet.» | الكميات فيها كسور لحد 3 أرقام (README §Quantities سطر 111–116، وQ-ERP-04)، والمرتجعات موجودة (README §Returns سطر 118 وما بعده) | README نفسه؛ `db/migrations/0019_returns.sql` |
| S-13 | `README.md` سطر 281–283 (§"Not in this first step") | password reset ودعوة بالإيميل مش موجودين؛ «Paymob credentials can be saved and checked»؛ «Shops need point-of-sale selling, which is not built yet» | الاسترجاع والدعوات شغالين بلينك محلي (README §Accounts سطر 79–85)؛ الكاشير شغال (README §ERP «Cashier»)؛ «تجربة» Paymob بترجع `403 paid_service_off` من غير اعتماد (`LAFTA_ZERO_COST_AUDIT.md`، الصف 4) | README؛ `tests/zero-cost-default.test.ts` |
| S-14 | `README.md` §"Notifications, integrations and plans" | «"Test" checks them with the service between two short transactions.» | البند اللي بعده بيقول إن الاختبار مرفوض لحد ما الخدمة تتعتمد. الجملة الأولى ناقصها الشرط | `LAFTA_ZERO_COST_AUDIT.md` |
| S-15 | `docs/architecture/LAFTA_ARCHITECTURE_ADAPTIVE_DASHBOARD.md` §"Data protection"، آخر نقطة | «The LAFTA operator console is not part of the company app and is not built (Q-UX-02).» | النص الأول من الجملة لسه صح، والتاني ("not built") بقى stale | D-PLATFORM-CONSOLE-001 |
| S-16 | `docs/architecture/LAFTA_ARCHITECTURE_COST_GUARDRAILS.md`، أول نقطة | «Exact OCR quantity and counting rules OPEN.» | طريقة العدّ اتحسمت (D-COST-002) وكمان التجديد (D-COST-003). الأرقام بس هي اللي لسه OPEN | السجل |
| S-17 | `docs/product/LAFTA_ZERO_ADDITIONAL_COST_POLICY.md` §"Explicitly still OPEN"، البند 1 والبند 2 | «Final per-plan quota and reset interval remain OPEN»؛ «What consumes quota ... OPEN» | فترة التجديد اتحسمت (D-COST-003)، واللي بيستهلك الحصة اتحسم (D-COST-002). الأرقام والمنطقة الزمنية لسه OPEN | السجل |
| S-18 | `docs/product/LAFTA_FEATURE_REGISTRY_PROPOSED.md` سطر 14 (F-UX-ADAPT-002، عمود Notes) | «The LAFTA operator console stays separate and unbuilt (Q-UX-02)» | اتبنى read-only | D-PLATFORM-CONSOLE-001 |
| S-19 | نفس الملف، جدول 2026-11-10، صف «LAFTA platform-owner console» | «OPEN QUESTION (Q-UX-02) / NOT IMPLEMENTED» | اتجاوزه الصف `platform-operator-console` في قسم 2026-11-11، بس من غير ما الصف القديم يتعلّم | نفس الملف |
| S-20 | نفس الملف، صف «Desktop and mobile experience» | «PARTIAL: not reviewed by eye on a phone» | اتعملت محاكاة viewport على Edge (46 عرض، 0 مشكلة). الموبايل الحقيقي لسه NOT TESTED. يعني الصف لسه صح، بس ناقصه المحاكاة | تقرير التاريخ §6 |
| S-21 | نفس الملف، سطر 1 وسطر 21 | البانر بيذكر D-COST-001 بس، و«لا يوجد تأكيد جديد بخلاف D-ORG-001..053» | فيه 8 قرارات معتمدة بعدهم (D-COST-001/002/003، D-UX-ADAPT-001، D-REPORT-SCOPE-001، والتلاتة بتوع 11 نوفمبر) | السجل |
| S-22 | `docs/product/LAFTA_PROJECT_CONTEXT.md` §2 البند 8 و9، §8، §9 | «Do not write code ... unless explicitly requested»، «The analysis stops here»، «Do not start Claude implementation work during discovery» | التنفيذ بدأ يوم 2026-11-08 (`7b6ad51`، PR #1)، وفيه 61 قرار معتمد. البانر في سطر 1 بيقول إن «historical stop-point ... is superseded»، بس من غير ما يذكر بداية التنفيذ، ومن غير علامة عند الفقرات نفسها | `git log`، وتقرير التاريخ §1.2 |
| S-23 | `docs/product/LAFTA_PROJECT_CONTEXT.md` §10 | «The LAFTA operator console is a separate open question (Q-UX-02)» | Q-UX-02 بقى PARTLY CLOSED | ملاحظة 2026-11-11 في الأسئلة المفتوحة |
| S-24 | `docs/product/LAFTA_PROJECT_CONTEXT_FULL_V1.md` سطر 17–21 وسطر 71–73 | «Execution: NO code, NO Claude implementation prompt»، «No implementation started» | فيه كود من 8 نوفمبر | `git log` |
| S-25 | `docs/product/LAFTA_PROJECT_CONTEXT_FULL_V1.md` سطر 1، و§"Files to use" | بيحيل لـ`LAFTA_DECISIONS_LOG_FULL_V1_REPLACE.md` و`LAFTA_PRODUCT_BLUEPRINT.md` و`LAFTA_PROPOSED_DECISIONS_PACK.md` وغيرهم | الملفات دي مش في المستودع (§1) | `git ls-files` |
| S-26 | `docs/product/LAFTA_DECISIONS_LOG.md` (والنسخة `_FULL_V1`) سطر 1–5 | البانرات واقفة عند 2026-11-10 | ناقصها بانر لـ2026-11-11 (D-FIX-P1-001، D-BOOK-GUARD-001، D-PLATFORM-CONSOLE-001). القرارات نفسها مكتوبة في آخر الملف | السجل، سطر 1069 وما بعده |
| S-27 | نفس الملف، سطر 8–11 | «Current authoritative checkpoint (Discovery Expansion 6.0) ... zero new approvals»، «Version: Discovery 5.1» | الملف كبر بعد كده. السطر بيقول على العناوين القديمة إنها "historical"، لكنه بيقدّم نفسه على إنه "current" | — |
| S-28 | نفس الملف، §"Discovery Expansion 6.0" (سطر 876–881) | «All proposed decisions are catalogued in `LAFTA_PROPOSED_DECISIONS_PACK.md`» | الملف مش موجود. الـ86 مقترح موجودين بس كصفوف F-D-* في سجل الميزات (§5) | `git ls-files`، والعدّ في §5 |
| S-29 | `docs/product/LAFTA_OPEN_QUESTIONS.md` Q-ERP-07 (سطر 83) | «written only by the operator script» | السكربت اسمه `scripts/approve-policy.ts`. كلمة "operator" بقت ملخبطة من ساعة ما ظهر "platform operator" (`scripts/platform-operator.ts`) | `git grep platform_policy_approvals` |
| S-30 | `docs/reports/2026-11-11/LAFTA_FULL_PROJECT_HISTORY_AND_READINESS.md` §1.2 (سطر 58–70)، §5.3، §8 | PRs مفتوحة، `main` عند `a4d253c`، وترتيب الدمج Squash | اتجاوزه الدمج يوم 13 نوفمبر | — **تقرير تاريخي: يفضل زي ما هو، من غير تعديل** |
| S-31 | `docs/reports/2026-11-09/LAFTA_GAP_REGISTER.md` P0-6؛ `docs/reports/2026-11-10/LAFTA_PLATFORM_AUDIT_AND_STATUS.md` الصف 19 | «مفيش لوحة إدارة لمالك LAFTA»، «NOT IMPLEMENTED» | اتبنت read-only | تقارير تاريخية: تفضل زي ما هي |

---

## 3. التناقضات (Contradictions)

### 3-A. نص تاريخي اتجاوزه نص بعده في نفس الملف، بس مش متعلّم (مش تناقض مع السلوك، لكنه ممكن يضلّل القارئ)

| # | الملف + المكان | النص القديم | النص اللي بعده وبيتجاوزه | الدليل |
|---|---|---|---|---|
| C-A1 | `LAFTA_DECISIONS_LOG.md` §"Implementation checkpoint — platform audit (2026-11-10)" ← جدول "Careful defaults"، صف «Cancelling a booking that already has an invoice» | «Still allowed, nothing is reversed» | D-BOOK-GUARD-001 (§"Founder direction checkpoint — 2026-11-11"): الإلغاء المباشر مرفوض | migration 0026 |
| C-A2 | نفس الملف، D-COST-002 §"Explicitly NOT approved"، البند 2 | «Calendar-month vs subscription-anniversary reset; carryovers ... remain OPEN» | D-COST-003: أول الشهر الميلادي ومن غير ترحيل | نفس الملف |
| C-A3 | نفس الملف، D-COST-001 سطر «OPEN:» | «quota counting/refund/reset rules» | D-COST-002 حسم العدّ والرجوع بعد الفشل، وD-COST-003 حسم التجديد. اللي لسه مفتوح: الأرقام، المنطقة الزمنية، والـrefund لقراءة اكتملت بس طلعت مش مفيدة خالص | نفس الملف |
| C-A4 | `LAFTA_OPEN_QUESTIONS.md`، صفوف Q-UX-02 وQ-BOOK-01 وQ-ROLE-01 وG-01..G-04 | الحالة OPEN وسلوك قديم | ملاحظة سطر 125 (2026-11-11). الملاحظة موجودة بس الصفوف نفسها مش متعلّمة | نفس الملف |
| C-A5 | `LAFTA_FEATURE_REGISTRY_PROPOSED.md`، جدول 2026-11-10، صف console | NOT IMPLEMENTED | صف `platform-operator-console` في قسم 2026-11-11 | نفس الملف |
| C-A6 | `LAFTA_PROJECT_CONTEXT.md` §2.8 و§2.9 و§8 و§9 | «Do not write code»، «stops here» | البانر في سطر 1 (جزئيًا) و§10 | نفس الملف |
| C-A7 | `LAFTA_DECISIONS_LOG.md`: 31 عنوان "Latest/Current authoritative checkpoint"، و18 قرار D-ORG ليهم عنوان "(OPEN QUESTION)" قبل "(FINAL APPROVAL)" (D-ORG-032 ليه 5 عناوين) | كل checkpoint بيقول إنه "authoritative" | سطر 8: «All older current/latest headings are historical snapshots». **التعليم موجود بس على مستوى الملف كله**، فده مقبول كتاريخ، لكنه بيلخبط القارئ | `grep` في السجل |
| C-A8 | `LAFTA_PROJECT_CONTEXT_FULL_V1.md` §"Historical original vision and working agreement (preserved)" | «Discovery paused» | النص اللي فوقه | **متعلّم صح.** ده المثال اللي المفروض باقي الملفات تمشي عليه |

### 3-B. تناقضات حقيقية: بين ملفات، أو بين ملف والسلوك الحالي

| # | الطرفين | التفاصيل | الحقيقة / الدليل | محتاج مين |
|---|---|---|---|---|
| C-B1 | `CLAUDE.md` سطر 29 (CI: «Do not start new GitHub Actions runs unless the founder asks (Q-CI-01); end the head commit message with `[skip ci]`») ↔ `dc28d7f` | `dc28d7f` اتعمل عمدًا من غير `[skip ci]` | **مش مخالفة للقاعدة:** القاعدة نفسها فيها "unless the founder asks"، والمؤسس طلب يوم 13 نوفمبر. المشكلة إن الاستثناء ده **مش متسجّل** في `CLAUDE.md` ولا في Q-CI-01 ولا في الـhandoff. وفيه نقطة متعلقة بيها: `ci.yml` بيشتغل على `push` لـ`main`، ورسالة الـmerge commit اللي GitHub بيعمله (`a70c3d9`) مافيهاش `[skip ci]`. يعني أي دمج في `main` من الواجهة بيشغّل CI مهما كانت رسالة آخر commit في الفرع. ونفس الكلام على `pull_request` في #38 | نسجّل الاستثناء (E-02، E-03). أي تغيير في السياسة أو في `ci.yml` قرار المؤسس (Q-CI-01). **مش بنقترح تغيير** |
| C-B2 | `CLAUDE.md` سطر 7 + `PROJECT_CONTEXT_FULL_V1` §"Source-of-truth precedence" + `PROJECT_CONTEXT.md` §10 ↔ محتوى السجلين | المرجع المذكور هو `LAFTA_DECISIONS_LOG.md`، لكن **توجيه المؤسس "Founder V1 Full-Scope Directive — 2026-11-07" مكتوب في `_FULL_V1` بس** | `git diff --no-index`: 14 سطر زيادة في `_FULL_V1` | المؤسس: يحدد أي ملف هو المرجع، أو يضيف التوجيه للملف التاني (E-06) |
| C-B3 | توجيه V1 الكامل (`_FULL_V1` و`PROJECT_CONTEXT_FULL_V1` سطر 5–11) ↔ `LAFTA_FEATURE_REGISTRY_PROPOSED.md` F-D-PLAT-001/002 (PROPOSED: «الإطلاق يبدأ بشريحة ضيقة»، «Core ثم منتج واحد») ↔ G-03/G-04 ↔ README سطر 3 | التوجيه بيقول صراحةً إن D-PLAT-001/002 «must not be used as the current release boundary». سجل الميزات بيعرض الصفين من غير الملاحظة دي. وفي نفس الوقت G-01..G-04 (أول منتج / MVP) DEFERRED | ده توتر في **النطاق**، مش في السلوك: الكود بنى كل الأنظمة، لكن ده **مش** اعتماد MVP، والتوجيه نفسه بيقول «scope directive, not approval of individual features» | المؤسس. نضيف تعليق بس (E-13، NEEDS FOUNDER APPROVAL لأي صياغة بتربط التوجيه بـG-01..04) |
| C-B4 | `README.md` سطر 3: «الأساس ... + أول شريحة للعيادات والصالونات» ↔ G-01..G-04 DEFERRED | الجملة ممكن تتقري كأن أول سوق أو أول MVP اتحدد | الجملة بتوصف PR #1 (`7b6ad51` "first clinic/salon slice") تاريخيًا، والـMVP مش متحدد | تعليق (E-14) |
| C-B5 | **D-UX-001** متذكور كقرار في: `LAFTA_DECISIONS_LOG.md` سطر 991 (و`_FULL_V1` سطر 1004)، و`LAFTA_FEATURE_REGISTRY_PROPOSED.md` F-UX-ADAPT-002 («CONFIRMED (D-UX-001 / D-ORG-003)»)، وتعليقات في الكود: `db/migrations/0024_product_activation.sql:1`، `src/modules/products/registry.ts:1`، `src/modules/products/activation.ts:1`، `src/app/app/settings/systems/page.tsx:1`، `src/app/app/page.tsx:1`. وعلى الفرع كمان: Q-SYS-01 («the rule since D-UX-001») | **مفيش أي مدخل اسمه D-UX-001 في أي سجل.** الأقرب في المحتوى D-ORG-003 (لوحة موحدة + إدارة لكل منتج). لكن الكود بيستند على D-UX-001 في «تشغيل/إيقاف المنتج»، وده سؤال مفتوح Q-UX-01 | أصل الـID ده **UNKNOWN**: ممكن يكون من مشروع ChatGPT قبل المستودع | المؤسس: يعرّف D-UX-001 أو يعتبره alias لـD-ORG-003 (E-07، NEEDS FOUNDER APPROVAL) |
| C-B6 | `CLAUDE.md` سطر 25 («The acceptance demo ... uses only `lafta_acceptance_demo`») ↔ README §"Acceptance demo" («`LAFTA_ACCEPTANCE_DB=lafta_acceptance_2` (the name must start with `lafta_acceptance_`)»). وعلى الفرع: `lafta_acceptance_solo` | README بيسمح بقاعدة تانية، و`CLAUDE.md` بيقول "only" | الكود (حسب README) بيقبل أي اسم بيبدأ بـ`lafta_acceptance_` | توضيح بسيط في `CLAUDE.md` (E-03b). مش محتاج المؤسس إلا لو عايز يقفلها على اسم واحد |
| C-B7 | README §"Demo company": `demo@lafta.app` وكلمة السر بتاعته مكتوبة في المستودع ↔ `CLAUDE.md` («Its passwords live in the git-ignored `.lafta-demo/`; never commit them») | قاعدة `CLAUDE.md` بتتكلم عن ديمو القبول بس، فمفيش مخالفة حرفية. لكن ده باسورد ثابت لديمو تاني (`db:seed-demo`) متسجّل في Git، والـhandoff بيقول «`lafta_demo_shop` و`lafta` ماتلمسوش» من غير ما يربط ده بالـseed | ملاحظة. محتاج قرار من المؤسس/الأمان: هل الباسورد ده يفضل مكتوب؟ | المؤسس |
| C-B8 | `LAFTA_OPEN_QUESTIONS.md` Q-COST-04 (OPEN: «How do duplicate recognition, branch permissions and audit history work without cross-tenant data leaks») ↔ D-COST-002 «Implementation status» + README §"AI and analytics" | الكود بيطبّق قاعدة محددة: SHA-256 لكل شركة، جوه الفروع المسموحة بس، ومن غير مشاركة النتيجة بين الفروع | السؤال لسه OPEN رسميًا، لكن التنفيذ موجود ومتختبر. ده **مش** تناقض مع السلوك. الفكرة إن السؤال ممكن يتقفل أو يتعلّم «implemented as code default» | المؤسس (يقفله أو يسيبه) |
| C-B9 | `PROJECT_CONTEXT_FULL_V1` و`PROJECT_CONTEXT` («No code / no implementation prompt authorized») ↔ وجود الكود من 8 نوفمبر | **مفيش في المستودع ID أو مدخل في السجل بيسجّل قرار المؤسس ببدء التنفيذ.** التاريخ مذكور بس في تقرير التاريخ §1.2 (من git) | UNKNOWN: هل الإذن ده متسجّل في مكان برا المستودع؟ | المؤسس، لو حب يسجّله. مش بنخترع ID |

---

## 4. قرارات معتمدة مش ظاهرة في الملفات المساندة

| القرار | سجل الميزات | الأسئلة المفتوحة | الـhandoff | `CLAUDE.md` | ملفات تانية ناقصاها |
|---|---|---|---|---|---|
| D-COST-002 / D-COST-003 | موجود (F-POL-COST-002/003) | Q-COST-02 «PARTLY CLOSED» ✓ | ✓ | ✓ | `LAFTA_ZERO_ADDITIONAL_COST_POLICY.md` (§OPEN)، و`LAFTA_ARCHITECTURE_COST_GUARDRAILS.md`، والـOPEN بتاع D-COST-001 جوه السجل نفسه |
| D-UX-ADAPT-001 | ✓ | ✓ | ✓ | ✓ | `LAFTA_PROJECT_CONTEXT_FULL_V1.md` (موجود في `PROJECT_CONTEXT.md` §10 بس) |
| D-REPORT-SCOPE-001 | صف في جدول الأنظمة بس (مافيش صف F-) | ✓ (Q-REPORT-*) | ✓ | ✓ | `LAFTA_PROJECT_CONTEXT.md` و`_FULL_V1` (الاتنين مش ذاكرينه) |
| D-FIX-P1-001 | ✓ (3 صفوف) | — | ✓ | ✓ (ضمنيًا: قواعد effective access وidempotency) | البانرات في أول السجلين؛ ملفات السياق |
| D-BOOK-GUARD-001 | ✓ | ملاحظة سطر 125 بس؛ **صف Q-BOOK-01 لسه بيقول «Allowed»** | ✓ | مذكور في القايمة | السجل: صف "Careful defaults" بتاع 2026-11-10 مش متعلّم (C-A1) |
| D-PLATFORM-CONSOLE-001 | ✓ في قسم 11 نوفمبر؛ **وغلط في صف 2026-11-10 وفي F-UX-ADAPT-002** | ملاحظة سطر 125 بس؛ صف Q-UX-02 بيقول «Not built» | ✓ | ✓ | README سطر 164؛ `LAFTA_ARCHITECTURE_ADAPTIVE_DASHBOARD.md`؛ `PROJECT_CONTEXT.md` §10 |
| Founder V1 Full-Scope Directive (2026-11-07، مالوش رقم) | **مش مذكور** (F-D-PLAT-001/002 من غير ملاحظة) | مش مذكور (G-03/G-04) | مش مذكور | مش مذكور | `LAFTA_DECISIONS_LOG.md` (موجود في `_FULL_V1` بس) |
| G-01..G-04 DEFERRED | ✓ (قسم 2026-11-10: «never means approved as MVP») | ملاحظة سطر 125 بس | ✓ | ✓ | README سطر 3 (C-B4) |
| D-ORG-001..053 | صفوف الأنظمة بتذكر D-ORG-001/002، 004..022 | ✓ | ✓ | ✓ | — |
| D-ORG-054 (OPEN) | F-D-ORG-054 PROPOSED | G-11 | — | ✓ | — |

---

## 5. مطابقة سجل القرارات

### 5.1 الـIDs على main (`LAFTA_DECISIONS_LOG.md` = `_FULL_V1` في كل الـIDs)

| العيلة | المدى | العدد | الحالة | ملاحظات |
|---|---|---|---|---|
| D-ORG | 001..053 | 53 | CONFIRMED | كل ID ليه عنوان. 18 ID ليهم أكتر من عنوان: D-ORG-032 ×5، و033، 034، 035، 036، 038، 039، 040، 041، 043، 044، 046، 047، 048، 049، 050، 051، 052 ×2 لكل واحد (عنوان "OPEN QUESTION" تاريخي وبعده "FINAL APPROVAL"). **ده مش تصادم IDs**، ده تاريخ القرار |
| D-ORG | 054 | 1 | **OPEN** | ليه إجابة PROPOSED كصف F-D-ORG-054 في سجل الميزات، وG-11 في الأسئلة |
| D-COST | 001..003 | 3 | CONFIRMED (2026-11-09) | D-COST-001 «restated» في checkpoint 11 نوفمبر، ومن غير ID جديد |
| D-UX-ADAPT | 001 | 1 | CONFIRMED (2026-11-09) | المدخل نفسه فيه «ID check» |
| D-REPORT-SCOPE | 001 | 1 | CONFIRMED (2026-11-10) | فيه «ID check» |
| D-FIX-P1 / D-BOOK-GUARD / D-PLATFORM-CONSOLE | 001 لكل واحد | 3 | CONFIRMED (2026-11-11) | الجدول بيقول «IDs ... were not in use» |
| **المجموع المعتمد** | | **61** | | الـhandoff و`CLAUDE.md` متسقين مع الرقم ده |
| G | 01..20 | 20 | معرّفين في `LAFTA_OPEN_QUESTIONS.md` بس. G-01..G-04 **DEFERRED** (السجل، 2026-11-11)، والباقي OPEN | السجل بيذكر G-01 وG-04 بس كمدى |
| PROPOSED operational defaults | — | 4 صفوف (checkpoint 2026-11-10) + 8 صفوف (2026-11-11) | PROPOSED، مش قرارات | صف «Cancelling a booking» (2026-11-10) اتجاوز (C-A1) |
| مقترحات Discovery 6.0 | F-D-ORG-054..084 (31)، F-D-CORE-001..015 (15)، F-D-BOOK (12)، F-D-COM (7)، F-D-OPS (9)، F-D-PLAT-001..012 (12) | **86** | PROPOSED | العدد **مطابق** لـ«Total proposed candidate decisions: 86» في السجل. الملف الأصلي (`LAFTA_PROPOSED_DECISIONS_PACK.md`) مش موجود، فسجل الميزات هو النسخة الوحيدة |
| توجيه V1 الكامل | — | 1 | «not a numbered D-ORG decision» | في `_FULL_V1` بس |

**فجوات وتصادمات:**
- **D-UX-001**: متذكور من غير تعريف (C-B5). ده أهم فجوة.
- **D-PLAT-001/002**: متذكورين في `_FULL_V1` (التوجيه) كـ«Earlier proposal D-PLAT-001/002». الموجود فعلًا F-D-PLAT-001/002. البادئة مختلفة بس المعنى واضح، فمفيش تصادم.
- **خطر تصادم في المستقبل:** صفوف F-D-ORG-055..084 بتستخدم نفس أرقام D-ORG. لو المؤسس اعتمد قرار جديد باسم «D-ORG-055» ومحتواه مختلف عن F-D-ORG-055، هيحصل لبس. التوصية (توثيق بس): أي اعتماد جديد في عيلة D-ORG لازم يتعمله ID check قصاد F-D-ORG-*.
- مفيش ID متكرر بمعنيين على main. الـIDs اللي اتضافت بعد 2026-11-09 كلها عليها «ID check».
- مدخل **ناقص في واحد من السجلين:** توجيه V1 الكامل، في `_FULL_V1` بس. ومفيش أي ID مرقّم موجود في سجل وناقص من التاني.
- البانرات (سطر 1–5) واقفة عند D-REPORT-SCOPE-001، فناقصها 11 نوفمبر (S-26).
- كل الـQ-IDs اللي في السجل (Q-BOOK-01، Q-CRM-01، Q-ERP-01/07، Q-PAY-01، Q-REPORT-01..04، Q-ROLE-01، Q-STORE-01/02، Q-UX-01..04) معرّفة في `LAFTA_OPEN_QUESTIONS.md`. ومفيش Q متذكور ومش معرّف.

### 5.2 اللي الفرع بيضيفه (**BRANCH-ONLY**، مستني مراجعة المؤسس)

السجلين على الفرع لسه متطابقين، والاتنين خدوا نفس الـ59 سطر. الفرق الوحيد بينهم هو نفس الفرق اللي على main.

| ID | النوع | الحالة على الفرع | تصادم مع main؟ |
|---|---|---|---|
| D-SITE-ENTRY-001 | قرار | CONFIRMED (experience requirement) | لأ (`git grep` على `a70c3d9` فاضي) |
| D-SITE-SHOWCASE-001 | قرار | CONFIRMED | لأ |
| D-SITE-MOTION-001 | قرار | CONFIRMED، **والحركة الزيادة مستنية Q-SITE-01** (فيه قرار معتمد وجواه جزء مش معتمد) | لأ |
| D-POS-OWNER-001 | قرار | CONFIRMED | لأ |
| D-POS-NOCRM-001 | قرار | CONFIRMED | لأ |
| D-ERP-SCOPE-001 | قرار | CONFIRMED | لأ |
| D-SYSTEMS-CATALOG-001 | قرار | CONFIRMED | لأ |
| D-UX-BACKOFFICE-001 | قرار | CONFIRMED كاتجاه، وQ-UX-03 لسه OPEN | لأ. بس هو بيعدّل عمليًا وصف Q-UX-03 على main («paper/ink/highlighter identity») |
| D-DELIVERY-001 | قرار | CONFIRMED | لأ |
| D-COST-001 (restated) ×2 | إعادة صياغة | — | — |
| Q-ONB-01 | سؤال | OPEN | لأ |
| Q-SITE-01..03 | أسئلة | OPEN | لأ |
| Q-SITE-04 | سؤال | DEFERRED (استضافة) | لأ |
| Q-CI-02 | سؤال | OPEN: «Nothing merged. main is still a4d253c» | لأ، بس **stale**: المؤسس دمج يوم 13 نوفمبر بـmerge commit لـ#37، وده واحد من الخيارات اللي السؤال عرضها |
| Q-POS-01..03 | أسئلة | OPEN (Q-POS-03 محتاج المحاسب) | لأ |
| Q-SYS-01..02 | أسئلة | OPEN. Q-SYS-01 **بيذكر D-UX-001** اللي مش معرّف | لأ |
| Q-TEST-01 | **NOTE مش سؤال** | «Fixed in the test» | لأ. بس الإصلاح نفسه موجود على main كـ`8f714d3`. والفرع **مافيهوش** `8f714d3` ولا `dc28d7f` ولا `a70c3d9`؛ فيه نفس محتوى `tests/operations.test.ts` عن طريق `aed455c`، و`git diff --stat` بين `a70c3d9` و`afa2215` على الملف ده فاضي. ممكن الـNOTE تتعلّم «also on main as 8f714d3» |

**ملاحظات تانية على الفرع:**
- الـhandoff على الفرع (سطر 38، 50) والتقرير `docs/reports/2026-11-12/LAFTA_SOLO_OWNER_ERP_REPORT.md` سطر 74 بيقولوا «`main` لسه `a4d253c`»، ودي بقت stale.
- `CLAUDE.md` على الفرع بيضيف D-SITE-*/D-POS-*/… للقايمة، وبيضيف 3 قواعد (POS، الكتالوج، الـonboarding). قاعدة الـCI ماتغيّرتش.
- الـhandoff على الفرع بيستخدم قاعدة `lafta_acceptance_solo` (C-B6).
- قبل أي PR من الفرع لازم `main` (`a70c3d9`) يدخل الفرع. ودي خطوة للمؤسس أو لصاحب الفرع، مش جزء من المراجعة دي.

---

## 6. جرد الأسئلة المفتوحة (main)

المفتاح: **Stale؟** = النص المكتوب بيختلف عن السلوك الحالي أو عن قرار بعده. **محتاج مين** = Founder / Accountant / Design / Legal / Nothing.

### 6.1 G-01..G-20 (`LAFTA_OPEN_QUESTIONS.md` سطر 9–30)

| ID | الحالة المكتوبة | السلوك الفعلي (سطر واحد) | Stale؟ | محتاج مين |
|---|---|---|---|---|
| G-01..G-04 | OPEN (في الجدول) | **DEFERRED** بقرار المؤسس 2026-11-11. ديمو بس، ومفيش إطلاق | أيوه (الصفوف مش متعلّمة) | Founder (لما يرجع لها) |
| G-05 | OPEN | مفيش قرار سوق أو قانون؛ ضريبة 14% قيمة في الكود مستنية المحاسب | لأ | Founder + Legal |
| G-06 | OPEN | باقات starter/growth/pro من غير أسعار؛ الأرقام provisional | لأ | Founder |
| G-07 | OPEN | المستخدم يقدر يبقى في كذا شركة، وفيه مبدّل شركات (GAP_REGISTER P0-3) | جزئيًا: فيه سلوك في الكود والسؤال لسه مفتوح | Founder (يأكد) |
| G-08 | OPEN | Organization = tenant بالـRLS؛ النشر المخصص مش موجود | لأ | Founder (لاحقًا) |
| G-09 | OPEN | استعادة الإدارة المتنازع عليها مش مبنية كمسار | لأ | Founder |
| G-10 | OPEN | مفيش رفع ملفات هوية | لأ | Founder + Legal |
| G-11 | OPEN | = D-ORG-054 | لأ | Founder |
| G-12، G-13 | OPEN | مش مبنيين | لأ | Founder + Legal |
| G-14 | OPEN | لوحة المنصة read-only، ومفيش وصول دعم لبيانات الشركات (Q-UX-02) | جزئيًا | Founder |
| G-15، G-16 | OPEN | جاهزية لكل منتج متنفذة كقيم افتراضية (D-ORG-009) | لأ | Founder |
| G-17 | OPEN | 6 أدوار نظام ثابتة + استثناءات؛ الأدوار المخصصة DEFERRED (Q-ROLE-01) | جزئيًا | Founder |
| G-18 | OPEN | العملاء سجلات على مستوى الشركة (Q-CRM-01) | لأ | Founder |
| G-19 | OPEN | الرسايل بتتعاد لحد 3 مرات؛ مفيش مدفوعات | لأ | Founder |
| G-20 | OPEN | توجيه V1 الكامل (في `_FULL_V1`) بيقول «لا تأجيل للمجالات». القايمة الفعلية للحاجات المؤجلة في السجل (2026-11-11) | أيوه (C-B3) | Founder |

### 6.2 أسئلة Q على main (38 سؤال)

| ID | الحالة المكتوبة | السلوك الفعلي (سطر واحد) | Stale؟ | محتاج مين |
|---|---|---|---|---|
| Q-COST-01 | OPEN | 30/50/300/2000 قيم في الكود provisional | لأ | Founder |
| Q-COST-02 | PARTLY CLOSED | المنطقة الزمنية = منطقة الشركة، إلا لو `LAFTA_OCR_PERIOD_TIMEZONE` اتحدد (`src/modules/plans/service.ts` سطر 72)؛ حد يومي 300 | لأ | Founder |
| Q-COST-03 | OPEN | pdftotext + Tesseract `ara+eng` كقيمة افتراضية في الكود؛ فيه فجوة في الدقة (COST-08) | لأ | Founder (بعد قياس) |
| Q-COST-04 | OPEN | SHA-256 لكل شركة جوه الفروع المسموحة؛ متختبر (D-COST-002) | جزئيًا (C-B8) | Founder (يقفله أو يسيبه) |
| Q-COST-05 | DEFERRED | كل الخدمات المدفوعة مقفولة | لأ | Founder |
| Q-COST-06 | OPEN | مفيش اتصال بمزود دفع؛ «تجربة» المفتاح بس، وبعد `payments` | لأ | Founder + Accountant |
| Q-ERP-01 | OPEN | ترحيل المرتجعات مقفول | لأ | Accountant + Founder |
| Q-ERP-02 | OPEN | `payment.overdraw` للمالك بسبب، وبعدها مراجعة | لأ | Accountant |
| Q-ERP-03 | OPEN | على مستوى الشركة، على رصيد الدفاتر | لأ | Accountant |
| Q-ERP-04 | OPEN | 0–3 أرقام عشرية لكل صنف | لأ (بس README سطر 274 stale، S-12) | Founder |
| Q-ERP-05 | OPEN | منشئ أمر الشراء يقدر يعتمده | لأ | Founder + Accountant |
| Q-ERP-06 | OPEN | صلاحية بس، من غير حد | لأ | Founder |
| Q-ERP-07 | OPEN | الترحيل مقفول لحد اعتماد في `platform_policy_approvals` | كلمة «operator script» ملخبطة (S-29) | Founder + Accountant |
| Q-SEC-01 | OPEN | الإضافة مباشرة للي عنده حساب | لأ | Founder |
| Q-SEC-02 | OPEN | التسجيل بيقول إن الإيميل موجود، مع حد معدل | لأ | Founder |
| Q-SEC-03 | OPEN | outbox محلي بس | لأ | Founder (تكلفة) |
| Q-UX-01 | OPEN | المالك بس، وكل المنتجات شغالة افتراضيًا | لأ (على الفرع: Q-SYS-01 بيمد السؤال) | Founder |
| Q-UX-02 | OPEN في الصف؛ PARTLY CLOSED في الملاحظة | لوحة read-only؛ مفيش وصول لبيانات الشركات | **أيوه** | Founder |
| Q-UX-03 | OPEN | prototype | لأ على main | Design + Founder |
| Q-UX-04 | OPEN | الكاشير محتاج اتصال | لأ | Founder |
| Q-UX-05 | OPEN | ترتيب ثابت: الأساسي، بعده الثانوي، بعده الباقي | لأ | Founder + Design |
| Q-UX-06 | OPEN / DEFERRED | مش مبني | لأ | Founder + Design |
| Q-UX-07 | OPEN | `ACTIVITY_PRODUCTS` في الكود | لأ | Founder |
| Q-UX-08 | OPEN | «أنظمة الشركة» / «الأصناف» / «منتجات المتجر» | لأ | Founder + Design |
| Q-REPORT-01 | OPEN / BLOCKED | `null` لمحدود الفروع | لأ | Founder |
| Q-REPORT-02 | OPEN / BLOCKED | القيود اللي من غير فرع بتدخل في إجمالي الشركة بس | لأ | Founder + Accountant |
| Q-REPORT-03 | OPEN | لازم نفس النطاق بالظبط | لأ | Founder |
| Q-REPORT-04 | OPEN | مش مبني | لأ | Founder + Accountant |
| Q-PAY-01 | OPEN | تشغيل واحد للشركة، بصلاحية على مستوى الشركة | لأ | Founder + Accountant |
| Q-STORE-01 | OPEN | مخزن شحن واحد | لأ | Founder |
| Q-CRM-01 | OPEN | أي حد شغله مع العملاء | لأ | Founder |
| Q-BOOK-01 | OPEN (needs the accountant) | **الإلغاء المباشر مرفوض** (D-BOOK-GUARD-001)؛ والصف بيقول «Allowed» | **أيوه** | Accountant + Founder |
| Q-ROLE-01 | OPEN في الصف؛ DEFERRED في الملاحظة | 6 أدوار + استثناءات | **أيوه** | Founder (مؤجل) |
| Q-OPS-01 | OPEN | مفيش نشر | لأ | Founder (تكلفة) |
| Q-STORE-02 | OPEN | حجز وقت الطلب؛ حدود 5/40/50%؛ ومفيش انتهاء | لأ | Founder |
| Q-PLAT-01 | OPEN | صاحب قاعدة البيانات بس، بالسكربت | لأ | Founder |
| Q-CI-01 | OPEN | `[skip ci]` افتراضيًا، والاستثناء بطلب المؤسس (13 نوفمبر) | **أيوه** (S-07) | Founder |
| Q-IDEM-01 | OPEN | المفتاح اختياري في الـAPI؛ الفورم دايمًا بيبعته | لأ | Founder |

### 6.3 أسئلة على الفرع بس (BRANCH-ONLY)

| ID | الحالة | السلوك على الفرع | ملاحظة | محتاج مين |
|---|---|---|---|---|
| Q-ONB-01 | OPEN | 3 خطوات للمالك؛ cookie لكل شركة | — | Founder + Design |
| Q-SITE-01 | OPEN | عرض لقطات على فرع الموقع | جزء من D-SITE-MOTION-001 مستني الموافقة | Founder + Design |
| Q-SITE-02 | OPEN | ادعاءات الموقع اتصححت | مرتبط بـG-01..04 | Founder |
| Q-SITE-03 | OPEN | نص «الخطة الكاملة» محفوظ ومتعلّم | — | Founder |
| Q-SITE-04 | DEFERRED | مفيش عنوان عام | تكلفة | Founder |
| Q-CI-02 | OPEN | — | **Stale:** الدمج حصل يوم 13 نوفمبر | Founder (يقفله) |
| Q-POS-01 | OPEN | أول مكان بيع = أول فرع | — | Founder |
| Q-POS-02 | OPEN | اللي يقدر يبيع يقدر يسجّل عميل | — | Founder |
| Q-POS-03 | OPEN | رصيد أول المدة عن طريق الجرد | — | Accountant |
| Q-SYS-01 | OPEN | كل الأنظمة شغالة عند الإنشاء | بيذكر D-UX-001 (C-B5) | Founder |
| Q-SYS-02 | OPEN | 4 مدفوعة + 3 مخططة | — | Founder |
| Q-TEST-01 | NOTE | اتصلح | مش سؤال؛ موجود على main كـ`8f714d3` | Nothing |

---

## 7. تعديلات مقترحة بأقل تغيير (مسودات، **ماتطبّقتش**)

قواعد المسودات دي: إضافة أو تعليق بس. مفيش حذف لتاريخ، ومفيش إعادة صياغة لقرار معتمد. اللي بيلمس معنى قرار أو بيحدد المرجع متعلّم **NEEDS FOUNDER APPROVAL**.

**E-01 — `docs/LAFTA_CURRENT_HANDOFF.md`، بعد سطر 3 (قبل «## الحالة في سطرين»):**
```
## تحديث 13 نوفمبر 2026
- `main` = `a70c3d9` (merge لـPR #37؛ parents `a4d253c` و`dc28d7f`). كل commits #31 إلى #37 جوه `main` (merge commit واحد، مش Squash لكل PR). جدول الـPRs تحت تاريخي (حالة 11 نوفمبر).
- `8f714d3` (إصلاح اختبار recurring tasks اللي كان بيعتمد على UTC) جوه `main`.
- #38 (`main` → `claude/project-thread-uoolzj`) اتدمج: الفرع الافتراضي القديم بقى `1e92907` وفيه `main`. الفرع الافتراضي على GitHub لسه هو القديم.
- CI: بطلب المؤسس يوم 13 نوفمبر اتعمل `dc28d7f` من غير `[skip ci]` عشان الـCI يشتغل على #37 (استثناء من Q-CI-01، والسياسة ما اتغيّرتش). الدمج في `main` برضه بيشغّل CI على push. النتايج: UNKNOWN من هنا.
- محليًا على `a70c3d9`: typecheck ناجح، `npm test` 41 ملف / 261 ناجح / 0 فاشل / 1 متخطّى، build ناجح.
- P0 بند 1 (دمج #31 إلى #37): اتعمل.
```

**E-02 — `docs/product/LAFTA_OPEN_QUESTIONS.md`، تحت جدول "Questions after the founder direction of 2026-11-11" (بعد سطر 132):**
```
**Note 2026-11-13 (Q-CI-01 stays OPEN):** at the founder's request, CI was run on PR #37 by an empty commit without `[skip ci]` (`dc28d7f`). The merge to `main` (`a70c3d9`) carries no `[skip ci]`, and `ci.yml` runs on every push to `main`, so merges made on GitHub start a run whatever the branch's last message says. Results: UNKNOWN here. The default in `CLAUDE.md` is unchanged.
```

**E-03 — `CLAUDE.md`، سطر 29 (CI)، إضافة جملة في الآخر من غير ما يتغيّر أي حاجة قبلها:**
```
Recorded exception: on 2026-11-13 the founder asked for CI on PR #37 (commit `dc28d7f`, no `[skip ci]`). A merge into `main` made on GitHub also starts a run (`ci.yml`: push to main).
```
ده توثيق لاستثناء، مش تغيير للسياسة. **(Founder review recommended.)**
**E-03b — `CLAUDE.md` سطر 25:** نضيف بعد «uses only `lafta_acceptance_demo`»: ` (or another database whose name starts with lafta_acceptance_, see README)`.

**E-04 — `docs/product/LAFTA_OPEN_QUESTIONS.md`، تعليقات على الصفوف (نضيف في آخر خلية الحالة، من غير ما نمسح حاجة):**
- سطر 5: ` (historical, 2026-11-07; current confirmed count: see LAFTA_DECISIONS_LOG.md)`
- G-01..G-04: ` → DEFERRED by the founder 2026-11-11 (see note below)`
- Q-UX-02: ` → PARTLY CLOSED 2026-11-11 by D-PLATFORM-CONSOLE-001 (read-only console built)`
- Q-BOOK-01: ` → since 2026-11-11 (D-BOOK-GUARD-001) direct cancel/no-show of an invoiced booking is refused; settlement still OPEN`
- Q-ROLE-01: ` → DEFERRED 2026-11-11`
- Q-CI-01، عمود الكود: ` (2026-11-13: dc28d7f ran CI on #37 at the founder's request)`
- Q-ERP-07: نضيف ` (scripts/approve-policy.ts)` بعد «the operator script».

**E-05 — `LAFTA_DECISIONS_LOG.md` و`LAFTA_DECISIONS_LOG_FULL_V1.md` (نفس النص في الاتنين):**
- بعد سطر 5، بانر جديد:
```
> **APPROVAL UPDATE — 2026-11-11:** D-FIX-P1-001, D-BOOK-GUARD-001 and D-PLATFORM-CONSOLE-001 are **CONFIRMED**; G-01 to G-04 are DEFERRED by the founder. See "Founder direction checkpoint — 2026-11-11" at the end of this file. All earlier decisions unchanged.
```
- جدول "Careful defaults" بتاع 2026-11-10، صف الحجز، نضيف في آخر الخلية: ` — superseded on 2026-11-11 by D-BOOK-GUARD-001 (direct cancel refused)`.
- D-COST-002 §"Explicitly NOT approved"، البند 2، نضيف: ` — reset and carry-over decided on 2026-11-09 by D-COST-003`.
- D-COST-001 سطر «OPEN:»، نضيف: ` (counting and failures decided by D-COST-002; renewal and carry-over by D-COST-003)`.
- سطر 878 (Discovery 6.0)، نضيف: ` (file not present in this repository; the 86 candidates survive as F-D-* rows in LAFTA_FEATURE_REGISTRY_PROPOSED.md)`.

**E-06 — توجيه V1 الكامل في `LAFTA_DECISIONS_LOG.md` — NEEDS FOUNDER APPROVAL:**
نضيف في `LAFTA_DECISIONS_LOG.md` نفس قسم "Founder V1 Full-Scope Directive — 2026-11-07" الموجود في `_FULL_V1`، بالحرف، أو على الأقل سطر إحالة: `> The founder's V1 Full-Scope Directive (2026-11-07) is recorded in LAFTA_DECISIONS_LOG_FULL_V1.md only.`. ونسجّل في `CLAUDE.md` إيه هو الملف المرجع. ده محتاج المؤسس لأنه بيحدد المرجع وبيأثّر على قراءة G-01..G-04 (C-B2، C-B3).

**E-07 — D-UX-001 — NEEDS FOUNDER APPROVAL:**
نضيف ملاحظة في آخر السجلين:
```
> **ID note (2026-11-13):** `D-UX-001` is cited (this log under D-UX-ADAPT-001, the feature registry F-UX-ADAPT-002, and code comments in migration 0024, products/registry.ts, products/activation.ts, settings/systems, app/page.tsx) but has no entry in either log. Its origin is UNKNOWN; the closest confirmed decision is D-ORG-003. Pending the founder: record D-UX-001, or treat it as a reference to D-ORG-003.
```

**E-08 — `docs/product/LAFTA_PROJECT_CONTEXT.md`، بعد سطر 3:**
```
> **HISTORICAL BASELINE (note 2026-11-13):** §2 items 8–9, §8 and §9 ("do not write code", "analysis stops here") describe the stop-point of the ChatGPT discovery phase. Implementation began on 2026-11-08 (PR #1, `7b6ad51`). The current confirmed decisions are in LAFTA_DECISIONS_LOG.md; the current state is in docs/LAFTA_CURRENT_HANDOFF.md. Q-UX-02 in §10 is PARTLY CLOSED (D-PLATFORM-CONSOLE-001, 2026-11-11).
```
(ملحوظة: الجملة دي مش بتسجّل إذن ببدء التنفيذ. ده لسه UNKNOWN، C-B9.)

**E-09 — `docs/product/LAFTA_PROJECT_CONTEXT_FULL_V1.md`، بعد سطر 3:**
```
> **Note 2026-11-13:** "Execution: NO code" and "No implementation started" are historical (code since 2026-11-08). Files referenced below (LAFTA_PRODUCT_BLUEPRINT.md, LAFTA_PROPOSED_DECISIONS_PACK.md, LAFTA_FULL_PLATFORM_ANALYSIS_V1.md, LAFTA_ROADMAP_PROPOSED.md, LAFTA_SOURCE_REVIEW.md, LAFTA_V1_*.md, LAFTA_ERP_SCREENSHOT_REVIEW.md) are not in this repository; "LAFTA_DECISIONS_LOG_FULL_V1_REPLACE.md" means LAFTA_DECISIONS_LOG_FULL_V1.md. Decisions after 2026-11-09 (D-UX-ADAPT-001, D-REPORT-SCOPE-001, D-FIX-P1-001, D-BOOK-GUARD-001, D-PLATFORM-CONSOLE-001) are in the decisions log.
```

**E-10 — `docs/product/LAFTA_ZERO_ADDITIONAL_COST_POLICY.md` §"Explicitly still OPEN":**
- البند 1، نضيف: ` — reset interval decided by D-COST-003 (1st of each calendar month, no carry-over); quota amounts and time zone still OPEN.`
- البند 2، نضيف: ` — decided by D-COST-002 (one unit per completed reading; duplicates, manual entry and engine failures free).`

**E-11 — `docs/architecture/LAFTA_ARCHITECTURE_COST_GUARDRAILS.md`، أول نقطة:** نضيف ` (counting: D-COST-002; renewal: D-COST-003; amounts still OPEN)`.

**E-12 — `docs/architecture/LAFTA_ARCHITECTURE_ADAPTIVE_DASHBOARD.md`، آخر نقطة في "Data protection":** نضيف ` — since 2026-11-11 a separate read-only console exists (D-PLATFORM-CONSOLE-001, LAFTA_ARCHITECTURE_PLATFORM_OPERATOR.md); it is still not part of the company app.`

**E-13 — `docs/product/LAFTA_FEATURE_REGISTRY_PROPOSED.md`:**
- سطر 1، نضيف: ` Later confirmed decisions (D-COST-002/003, D-UX-ADAPT-001, D-REPORT-SCOPE-001, D-FIX-P1-001, D-BOOK-GUARD-001, D-PLATFORM-CONSOLE-001) have their own rows below.`
- F-UX-ADAPT-002، الملاحظات: ` (since 2026-11-11: built separately, read-only; see platform-operator-console)`.
- جدول 2026-11-10، صف console: ` → superseded 2026-11-11, see platform-operator-console row`.
- صف «Desktop and mobile»: ` (2026-11-11: 46 viewport simulations on local Edge, 0 issues; real phone NOT TESTED)`.
- F-D-PLAT-001/002 — **NEEDS FOUNDER APPROVAL:** ` Note: the founder's V1 Full-Scope Directive (2026-11-07, in LAFTA_DECISIONS_LOG_FULL_V1.md) says this proposal must not be used as the current release boundary; G-01..G-04 are DEFERRED.`

**E-14 — `README.md`:**
- سطر 3، نضيف: ` (أول شريحة اتبنت في PR #1؛ مش اختيار سوق أو MVP، G-01..G-04 مؤجلين)`.
- سطر 164، نضيف بعد «was not built.»: ` (Update 2026-11-11: a separate read-only operator console now exists at /platform; see "The LAFTA platform operator console" below.)`
- سطر 274، نضيف: ` (Superseded: quantities up to 3 decimals per item, see "Quantities"; returns exist, see "Returns".)`
- §"Not in this first step" (سطر 281)، نضيف تحت العنوان: `> Historical list from the first slice. Since then: password recovery and invitations (local links), the cashier (POS), and returns exist; testing a Paymob key is refused without approval (paid_service_off).`
- §Integrations، بعد «"Test" checks them with the service»: ` (only once that service is approved in LAFTA_PAID_SERVICES; see next point)`.
- §"Demo company": من غير تعديل. الباسورد الثابت قرار للمؤسس (C-B7).

**E-15 — `docs/LAFTA_ZERO_COST_AUDIT.md`:**
- سطر 3، نضيف: ` (آخر قسم: 11 نوفمبر؛ ملاحظة CI 13 نوفمبر تحت)`.
- بعد سطر 47 (تحديث 11 نوفمبر، نقطة GitHub Actions)، نضيف: `- 13 نوفمبر: بطلب المؤسس اتشغّل CI على #37 (\`dc28d7f\` من غير \`[skip ci]\`)، والدمج في \`main\` بيشغّل CI على push. ده استثناء متسجّل، وQ-CI-01 لسه OPEN.`

**E-16 — التقارير (`docs/reports/**`):** **من غير أي تعديل.** دي أدلة تاريخية. الإحالة ليها تبقى من الـhandoff بس.

**E-17 — الفرع (BRANCH-ONLY، لصاحب الفرع بعد ما يدخّل `main` فيه):**
- الـhandoff على الفرع سطر 38 وسطر 50، وتقرير `2026-11-12` سطر 74: نعلّم «`main` لسه `a4d253c`» بـ` (stale since 2026-11-13: main = a70c3d9)`.
- Q-CI-02: ` → the founder merged #37 with a merge commit on 2026-11-13 (a70c3d9); close or keep for the default-branch question`. ده **NEEDS FOUNDER APPROVAL** للقفل.
- Q-TEST-01: ` (same fix on main as 8f714d3)`.
- Q-SYS-01: نفس ملاحظة D-UX-001 (E-07).

---

## 8. خلاصة نقاط المراجع المستقل (اتحققت منها)

| # | النقطة | النتيجة |
|---|---|---|
| 1 | الـhandoff stale في موضوع الـPRs و`main` | **صح** (S-01..S-03). وزيادة: الدمج حصل بـmerge commit، مش Squash بالترتيب |
| 2 | `PROJECT_CONTEXT.md` فيه نقطة الوقف «لا تكتب كود» | **صح** (S-22، C-A6). البانر بيتجاوزها جزئيًا بس، والفقرات نفسها مش متعلّمة. وفي `_FULL_V1` نفس النص متعلّم صح كتاريخ |
| 3 | الملفات المزدوجة | السجلين **متطابقين** ما عدا البانر وتوجيه V1 الكامل (في `_FULL_V1` بس). وملفين السياق **مختلفين في المحتوى**، والاتنين بيدّعوا إنهم المرجع. المرجع المكتوب للقرارات `LAFTA_DECISIONS_LOG.md`، بس ناقصه التوجيه (C-B2) |
| 4 | أسئلة اتجاوزها كلام بعدها في نفس الملف | **صح وأوسع من كده:** Q-UX-02، Q-BOOK-01، Q-ROLE-01، G-01..G-04، Q-CI-01، وسطر 5 (عدد المعتمد). وفي السجل: صف الحجز 2026-11-10، وD-COST-002 «NOT approved» قصاد D-COST-003، وOPEN بتاع D-COST-001. وفي سجل الميزات: صف console. وفي سياسة التكلفة وملف المعمار: بنود العدّ والتجديد. وQ-COST-04 (C-B8) حالة قريبة |
| 5 | `[skip ci]` قصاد طلب المؤسس | **استثناء مش متوثّق**، مش مخالفة (القاعدة نفسها بتقول "unless the founder asks"). وكمان: الدمج على GitHub بيشغّل CI على `main` مهما كانت العلامة. السياسة ما اتلمستش |
| 6 | G-01..G-04 مؤجلين، ووجود الموديولات مش معناه MVP | **صح ومكتوب** في السجل وسجل الميزات. الاستثناء: README سطر 3، وصفوف F-D-PLAT-001/002 قصاد توجيه V1 الكامل (C-B3، C-B4) |

اكتشافات زيادة مش في ملاحظات المراجع: D-UX-001 من غير تعريف ومستخدم في الكود (C-B5)؛ 10+ ملفات بيتشار لها ومش موجودة؛ تناقضات جوه README (S-11..S-14)؛ باسورد ديمو ثابت مكتوب في README (C-B7)؛ الفرع مافيهوش `8f714d3`/`a70c3d9` وكذا ملف فيه بيقول «main = a4d253c».
