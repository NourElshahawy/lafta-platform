> **Approval checkpoint 2026-11-09:** D-COST-001 is now **CONFIRMED** and supplements the previous 53 confirmed D-ORG decisions. Existing question list remains open unless a later explicit approval resolves it. The questions at the end about OCR quotas, paid integrations and local hardware are still **OPEN**.

# LAFTA — Open Questions & Approval Gates | 2026-11-07

**Current:** 53 CONFIRMED; all expansion proposals remain PROPOSED. No further approval has been granted in this turn.

## أسئلة حاسمة قبل اعتماد المنتج الأول أو تحديد الـMVP

| Gate | OPEN QUESTION | Why it matters | Recommendation |
|---|---|---|---|
| G-01 | من أول عميل مستهدف؟ شركة ملاعب / مساحات / خدمات / أخرى؟ | يحدد رحلة المستخدم والإيراد | مقابلات قصيرة مع عملاء حقيقيين قبل MVP |
| G-02 | ما المشكلة التجارية الأشد إلحاحًا التي سندفع لحلها؟ | يمنع بناء منصّة ضخمة قبل التحقق من الطلب | تعريف مهمة واحدة قابلة للقياس |
| G-03 | هل أول منتج هو حجز أم إدارة عمليات أم متجر؟ | محرك المنصة يتغيّر وفق المنتج الأول | لا نفترض أن الحجز معتمد MVP |
| G-04 | ما الـMVP الذي يحقق قيمة مستقلة في 1–2 سيناريو؟ | يناسب تأسيس فردي | Core صغير + مسار عمل واحد |
| G-05 | ما السوق والبلد والقوانين الملزمة؟ | يؤثر على الهوية والخصوصية والإخطارات والمدفوعات | مراجعة قانونية حسب الاختصاص |
| G-06 | ما نموذج سعر الشركة والباقات وتكلفة الخدمة؟ | يحدد استدامة SaaS | اختبار التسعير قبل الالتزام |
| G-07 | هل تنشأ عدة شركات لنفس المستخدم وكيف تنتقل بينها؟ | حدود العزل والتفويض | فصل عضويات الشركات بوضوح |
| G-08 | ما تعريف Tenant في النشر المشترك والمخصص؟ | أمان البيانات وقابلية التوسع | فصله عن تعريف Organization حتى يقرّر |
| G-09 | أي العمليات تتطلب شخصين حقيقيين؟ ومن المُعتمد الخارجي عند فريق فردي؟ | قرارات استعادة عالية الخطورة | بدون مُعتمد متاح، لا استعادة متنازع عليها |
| G-10 | متى وكيف يُحذف أو يُحتفظ بملف هوية؟ | مسؤولية كبيرة على المنصة | حد جمع البيانات قدر الإمكان |
| G-11 | من يسمح بخفض تصنيف النسخة المحجوبة؟ | D-ORG-054 مفتوح | تفويض صريح واعتماد مستقل للحالات الخطرة |
| G-12 | متى يُعتبر خطر كشف البيانات جسيمًا؟ | يحكم D-ORG-050 | تقييم الحالة والأثر على الأشخاص |
| G-13 | ما سجلات الإثبات عند الكشف الأمني وكم مدة حفظها؟ | التحقيق والدفاع عن الحقوق | تحديد الحد الأدنى من البيانات |
| G-14 | ما تصاريح الدعم وكيف تُراجع؟ | لا تداخل بين منصة LAFTA وشركات العملاء | نطاق قضية محدود وسجل وصول |
| G-15 | أي حالات للفرع/المنتج وعند الإغلاق ماذا يحدث للالتزامات؟ | سلامة الحجوزات والمخزون | منع الحذف دون مسار مراجعة |
| G-16 | متى يكون الفرع جاهزًا في كل منتج؟ | تفعيل العملاء | قائمة مخصصة لكل منتج |
| G-17 | ما جدول الأدوار الافتراضية، وتصنيف الصلاحيات الحساسة؟ | يحدد UX الأمن | قوالب ثم تخصيص ومراجعة |
| G-18 | ما البيانات المشتركة بين المنتجات ومن يراها؟ | CRM وتقارير موحدة | لا مشاركة تلقائية للبيانات الحساسة |
| G-19 | ما مدة إعادة المحاولة للمدفوعات والإشعارات والتكاملات؟ | تكرار العمليات | فصل العملية والرسالة والنتيجة |
| G-20 | أي وظائف السوق/ERP/AI/التجارة ستُؤجّل؟ | منع تمدد الـMVP | DEFERRED افتراضيًا حتى تحقق الطلب |

## هل هناك تعارض مع القرارات المعتمدة؟

- لا يجوز تحويل صلاحية مؤقتة أو قيد أمني إلى امتياز دائم؛ أي صياغة توحي بذلك تُرفض.
- أي تصور يسمح بالتخصيص الفردي من دون أولوية المنع الصريح يتعارض مع D-ORG-017.
- أي تصور يربط فرعًا جديدًا أو يفعله للعملاء تلقائيًا يتعارض مع D-ORG-007 وD-ORG-008.
- أي تصور يسمح بنقل/إلغاء التزامات متأثرة بالتعطل آليًا يتعارض مع D-ORG-011.
- أي تصور يمنح الدعم أو المُعتمد بيانات التشغيل لمجرد دوره يتعارض مع D-ORG-024 وD-ORG-027.
- أي تصور يسمح باستمرار قيد أمني بعد Hard Expiry بلا تجديد مستقل يتعارض مع D-ORG-032.

## نقاط ينبغي مراجعتها خارجيًا

الأطر الأمنية العامة (NIST وOWASP) صالحة كمقارنة؛ لا تُفسّر كالتزام قانوني لـLAFTA. خصوصية البيانات، حقوق الأفراد، الإخطارات وأزمنة الاحتفاظ والمدفوعات تحتاج دراسة قانونية حسب السوق المختار. 


---

## Cost-policy implementation questions (D-COST-001 — CONFIRMED governing constraint)

| ID | Status | Question |
|---|---|---|
| Q-COST-01 | OPEN | Which company/plan gets which monthly OCR quota? Twenty was an example; source defaults of 30/50/300/2000 are not business approval. |
| Q-COST-02 | PARTLY CLOSED by D-COST-002 and D-COST-003 | **Decided:** counting (D-COST-002); renewal on the 1st of each calendar month and no carry-over (D-COST-003). **Still OPEN:** which time zone draws the month line (org's own vs one platform zone; code default: org's own, setting `LAFTA_OCR_PERIOD_TIMEZONE`), month of a reading in flight at midnight (code: the month its reservation started), daily upload/processing cap (code: 300/day, provisional), quota when a user cancels or deletes a document, and refunds for a completed but wholly unusable reading. |
| Q-COST-03 | OPEN | Which exact OCR pipeline meets Arabic/English receipt accuracy and CPU/RAM limits on existing hardware? |
| Q-COST-04 | OPEN | How do duplicate recognition, branch permissions and audit history work without cross-tenant data leaks or duplicate postings? |
| Q-COST-05 | DEFERRED | Which live external hosting, messaging, payment and statutory integrations will need explicit budget approval before launch? |

**Clarification:** Choosing an OCR library or a plan limit is **not** authorized merely because D-COST-001 is confirmed.


---

## ERP accounting questions for the accountant (built as settings, not decided)

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-ERP-01 | OPEN | Return policy: return window, refund method (cash, card, transfer, store credit, offset), cost of returned goods, tax treatment, who approves, whether inspected items go back to stock. | Returns can be drafted, reviewed and approved; posting to stock and the books is off (`return_settings.posting_enabled = false`). |
| Q-ERP-02 | OPEN | Can a payment ever go beyond the cash or bank book balance, up to what amount, and who may do it? | Refused for everyone without `payment.overdraw` (owner only by default); the holder goes ahead with a reason and the payment waits for review. The company can switch it off (`funds_settings.overdraw_policy = never`). |
| Q-ERP-03 | OPEN | Is the cash check per company or per branch drawer? Is it on the book balance or the real bank balance? How often is the bank statement entered? | Per company, on the book balance; the real bank balance is entered by hand and only compared. |
| Q-ERP-04 | OPEN | Final limits for fractional quantities (decimals per item or per unit, more than 3 decimals). | Per item, 0 to 3 decimals, whole units by default. |

---

## Hardening and UX questions (2026-11-09, recorded as BLOCKED — OPEN QUESTION)

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-SEC-01 | OPEN | When an owner adds someone who already has a LAFTA account, must that person accept first? | They are added directly (as before); new emails get a single-use 7-day invitation. |
| Q-SEC-02 | OPEN | Signup says when an email is already registered. Hide it (and send a "you already have an account" email instead)? | Kept, slowed by the signup rate limit (5 per hour per address). |
| Q-SEC-03 | OPEN | Which real email service, if any, and at what cost (D-COST-001)? | Local outbox only: files in `.lafta-mail/` in development, held in production. SMTP needs `LAFTA_PAID_SERVICES=email` and is not built. |
| Q-ERP-05 | OPEN | May the person who created a purchase order approve it, or is a second approver required, and above what amount? | Allowed as before (flow check E-05e). |
| Q-ERP-06 | OPEN | Discount and price-override limits per role. | Permission only (`discount.give`, `price.override`), audited, no amount limit. |
| Q-ERP-07 | OPEN | Return posting policy (see Q-ERP-01) and who signs it off. | Posting stays off. Switching it on needs a recorded founder + accountant approval in `platform_policy_approvals` (written only by the operator script); none is recorded. |
| Q-UX-01 | OPEN | Who may switch a product on or off for a company, and does the plan decide it? | Owner only (`org.manage`), audited, data kept. All products on by default. |
| Q-UX-02 | OPEN | The LAFTA platform-owner console: what may LAFTA staff see of a company, under which approved policy? | Not built. The company app gives LAFTA no access to company data. |
| Q-UX-03 | OPEN | Final visual design of the company app, including the dashboard's widgets, their order and the shortcuts. | The frame is a reviewable prototype using the LAFTA paper/ink/highlighter identity; not approved as final. The adaptive principle itself is now CONFIRMED (D-UX-ADAPT-001); only the look and exact content stay open. |
| Q-UX-04 | OPEN | Offline use of the cashier (POS). | Not built; the cashier needs a connection. |

## Adaptive dashboard questions (2026-11-09, after D-UX-ADAPT-001)

Closed by D-UX-ADAPT-001: whether the company dashboard should adapt to the company's activities, enabled products, the viewer's role and permissions, and branch scope. **CLOSED — CONFIRMED.**

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-UX-05 | OPEN | How do secondary activities weigh against the primary one when ordering the dashboard, and may the owner change that order? | Fixed code default: products that fit the primary activity come first, then those that fit a secondary activity, then the rest in the usual order. Nothing is hidden. The owner cannot change it yet. |
| Q-UX-06 | OPEN / DEFERRED | Customization later: per role, per company or per user; which widgets; where it is saved; accessibility. | Not built. No layout or widget preference is stored. |
| Q-UX-07 | OPEN | Which activity fits which product (for example: is a gym a booking business, a retail one, or both)? | A starting map in code (`ACTIVITY_PRODUCTS` in `src/modules/dashboard/adaptive.ts`), like the activity list itself (D-ORG-002 list still open). It only changes order and setup hints. |
| Q-UX-08 | OPEN | Final names in the menu: "أنظمة الشركة" for LAFTA products and "الأصناف" for stock items. | The menu and dashboard say "أنظمة الشركة"; the ERP keeps "الأصناف"; the store keeps "منتجات المتجر". Proposed names only. |

## Report scope questions (2026-11-10, after D-REPORT-SCOPE-001)

Closed by D-REPORT-SCOPE-001: whether `reports.view` in one branch may show whole-company analytics. **CLOSED — CONFIRMED: it may not.**

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-REPORT-01 | OPEN / BLOCKED | Should customers and leads belong to a branch (for example the branch that first served them, or the lead owner's branch) so that "new customers" and "leads by source" can be shown per branch? | Not attributed. A branch-limited person gets no number for either (`null`); company-wide viewers see the company figure. No rule is invented. |
| Q-REPORT-02 | OPEN / BLOCKED | Journal entries without a branch (manual entries may be posted without one): must every revenue or expense entry name a branch, or is there an approved way to share company-level amounts between branches? | Entries without a branch are counted only in the company total. Branch-limited totals leave them out, and the analytics screen says so. |
| Q-REPORT-03 | OPEN | May a person with several branches read a saved summary that was written for only some of those branches? | No. A summary is shown only to a reader whose branch scope is exactly the scope it was written for, so it always matches the numbers beside it. |
| Q-REPORT-04 | OPEN | Branch-level financial statements (trial balance, income statement, balance sheet, receivables) for branch-limited people. | Not built. Financial reports need company-wide `reports.view`; a branch-limited person gets none. |

## Platform audit questions (2026-11-10)

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-PAY-01 | OPEN | Should payroll be run per branch (one run per branch, a branch manager or branch accountant preparing it), or stay one run per company? | One run per company. Reading, changing and paying it need `payroll.manage` company-wide; a branch-limited person sees only their branches' employees. |
| Q-STORE-01 | OPEN | One online store ships from one warehouse. Should a company sell online from several branches, and who then sees which orders? | Orders belong to the shipping branch; the warehouse cannot change while orders are open. |
| Q-CRM-01 | OPEN | Who may see the customer list (names and phones), and should customers belong to a branch (see Q-REPORT-01)? | Anyone with customer-facing work in any branch; customers are company records. |
| Q-BOOK-01 | OPEN (needs the accountant) | What happens when a booking that already has an issued or paid invoice is cancelled or marked no-show: refuse, void the invoice, or refund? | Allowed; the invoice, payment and revenue stay as they are. |
| Q-ROLE-01 | OPEN | Custom roles are CONFIRMED in principle (D-ORG-014/015) but not built. Which ready-made roles are needed first (for example a CRM-only employee, a cashier separate from reception, a storekeeper)? | Six fixed system roles plus individual exceptions. |
| Q-COST-06 | OPEN | Approving a payment provider: `LAFTA_PAID_SERVICES=payments` only allows checking a saved key today. Card checkout itself is not built and needs its own decision, provider choice and accountant review. | No call to any payment provider. |
| Q-OPS-01 | OPEN | Hosting, backups, monitoring and the support process for a pilot (all may cost money: D-COST-001 applies). | Nothing is deployed. |

## Questions after the founder direction of 2026-11-11

Status changes (nothing removed): **Q-UX-02** is PARTLY CLOSED: a read-only platform operator console exists (D-PLATFORM-CONSOLE-001); what LAFTA staff may see or do in a company stays OPEN. **Q-BOOK-01** stays OPEN; until it is decided an invoiced booking cannot be cancelled directly (D-BOOK-GUARD-001). **G-01 to G-04** are DEFERRED by the founder. **Q-ROLE-01** is DEFERRED.

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-STORE-02 | OPEN | Online orders: should stock be reserved when the visitor orders or when staff confirm? How long may an unconfirmed order hold stock before it lapses, and who is told? Are 5 per phone, 40 per store and 50% of stock the right ceilings? | Reserved at order time; unconfirmed orders are bounded by those ceilings and never lapse by themselves (staff confirm or cancel). |
| Q-PLAT-01 | OPEN | Who may be a platform operator in production, how are they named and reviewed, and is a second factor required? | Named only by the database owner with `scripts/platform-operator.ts`; ordinary password sign-in; revoking ends their sessions. |
| Q-CI-01 | OPEN | The repository is private, so GitHub Actions minutes count against the account's plan. Is CI on every pull request acceptable, or should it run only on request? | PRs #35 to #37 were pushed with `[skip ci]`; tests were run locally. The workflow file is unchanged. |
| Q-IDEM-01 | OPEN | Should the API require an idempotency key for money and stock operations (refusing requests without one)? | Optional. The app's own forms always send one; a client that sends none can still repeat itself. |

## Questions after the site and first-run work of 2026-11-11

Nothing above was removed or closed by this work.

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-ONB-01 | OPEN | The first-run guide: are these the right three steps and words, should invited employees get a short welcome of their own, and should "closed" be remembered on the account instead of in the browser? | Owner only; three optional links; closing is remembered by a cookie per company in that browser; it leaves by itself when the first item/service and a second member exist. No employee welcome. |
| Q-SITE-01 | OPEN | Final visual design of the real-screenshot showcase on the site: its place on the front page (it replaced the drawn dashboard), the look of the numbered points, and the one added motion (a screenshot put down like a sheet), which goes beyond the site's "pen and dot only" rule. | A first proposal on the site branch, awaiting the founder's review. Not merged. |
| Q-SITE-02 | OPEN | Marketing claims on the site that the platform does not do were changed: card and wallet payment, an invoice issued "by itself", the "free" plan, and the 14-day trial were removed or reworded, and the plans section now says prices and plans are not decided. Is the new wording right, and should the plans section stay at all before G-01 to G-04 are decided? | Reworded as described; the plan names and their one-line differences were kept and marked as an early idea. No price, trial or limit is stated. |
| Q-SITE-03 | OPEN | The system pages still describe each system as planned (for example offline selling, deposits, WhatsApp reminders, FIFO, a drag-and-drop editor, a custom domain). They are now headed "the full plan" under a "working today" section taken from the platform's registry. Should the planned copy be cut down to what exists, and who keeps `content/showcase/today.js` true as the platform changes? | Planned copy kept and labelled as the plan; "working today" and "not available yet" added for all ten systems; drawn previews labelled as illustrations. The product's screens are Arabic only, and the English pages say so. |
| Q-SITE-04 | DEFERRED (needs hosting, D-COST-001) | The public address of the platform that the site's buttons point to. | No default. Without `NEXT_PUBLIC_PLATFORM_URL` the site shows no sign-up link and says sign-up is not open. |
| Q-CI-02 | OPEN | Merging the stacked PRs #31 to #37: squash in order conflicts from #34 on (each branch repeats the earlier commits), and no GitHub tool or token was available to the agent. Merge commits in order, or one squash of #37, both give exactly the tested tree. Which does the founder want, and may the CI run that a push to `main` starts be spent? | Nothing merged. `main` is still `a4d253c`. The combined tree (`48eb43e`) was tested locally. |

## Questions after the solo-owner and catalog work of 2026-11-12

Nothing above was removed or closed by this work.

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-POS-01 | OPEN | A company with no branch needs a stock place to sell from. Should a warehouse be allowed without a branch, or is "the place you sell from is your first branch" the right model? | The owner names the place once; it is recorded as the first branch with its warehouse and register. Online-only companies that never use the cashier stay without branches. |
| Q-POS-02 | OPEN | May a cashier record a new customer at the counter, or only choose an existing one? | Whoever may sell may record one (name, optional phone). No CRM lead is made. |
| Q-POS-03 | OPEN | Opening stock is entered through the stock count, which posts the difference to "stock count differences". Should opening balances have their own entry and account? (Needs the accountant.) | Unchanged behaviour; the screen now names it «رصيد أول المدة والجرد» and explains it. |
| Q-SYS-01 | OPEN | A new company is created with every system on (the rule since D-UX-001). The catalog asks the owner to choose, but "skip" keeps everything on. Should a new company start with nothing on until the owner chooses, and should partial systems need an explicit tick? | Everything on at creation, as before; the suggestion ticks only what fits the activity; skipping is an explicit "keep all on". |
| Q-SYS-02 | OPEN | Which locked and planned entries should the catalog show, and with which words? | Four paid services from the cost policy, and three planned items (custom roles, e-invoicing, offline cashier). |
| Q-TEST-01 | NOTE | `tests/operations.test.ts` took "today" from the UTC date while the service uses the company's time zone, so it failed every night between midnight in Cairo and midnight UTC. | Fixed in the test (it now asks the company's own day). No product code changed. |

## Questions after the two-systems direction of 2026-11-13

Nothing above was removed. The Q-SALE, Q-CUST, Q-SEC-04, Q-ERP-08, Q-STORE-03 and Q-ACC-01 questions were first proposed by the repository audit of 2026-11-13 (`docs/reports/2026-11-13/audit/OPEN_QUESTIONS_DRAFT.md`), and their IDs were checked unused. Q-SALE-01 is recorded here, not decided.

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-SCOPE-01 | OPEN | Which deferred system comes back first, and on what evidence? | None comes back without a recorded decision (D-SCOPE-003). |
| Q-SCOPE-02 | OPEN | Data already saved in deferred products: open online orders that hold stock, CRM leads and tickets, operations tasks, published sites and portal links. Close them, hand them over, or keep them as they are? | Kept as they are and closed for everyone. Stock held by open online orders stays held. Only demo data exists today. |
| Q-SCOPE-03 | OPEN | When a deferred product comes back, should it open for every company that never switched it off (today's rule), or start off for companies created while it was deferred? | It opens for every company without an "off" row. |
| Q-SCOPE-04 | CLOSED 2026-11-13 | The text of D-REORG-001, D-REORG-002 and D-REORG-003, named in the 2026-11-13 checkpoint. | Received from the founder and recorded in the Decisions Log. |
| Q-DESIGN-01 | CLOSED 2026-11-13 | The two reference images (dashboard and site) for the new visual identity (D-DESIGN-001). | Received with D-REORG-003. |
| Q-ACC-01 | OPEN | Second-person rules and a solo owner: the manual journal entry (O-015, kept by D-SCOPE-004), the review of a payment above the book balance, and refund approval. | Unchanged: an owner with no staff cannot complete a manual journal entry. |
| Q-SALE-01 | OPEN | In the first release, is the main sale the instant cashier receipt, the credit invoice to a named customer, or both? | Both are built and tested; no priority is set. |
| Q-SALE-02 | OPEN | Mixed payment (cash and card) in one cashier sale: needed? How is it posted and closed in the shift? | One method per sale. |
| Q-SALE-03 | OPEN | "Amount received and change": shown only, or recorded? | Not shown. |
| Q-SALE-04 | OPEN | Voiding a wrong cashier sale in the same shift: allowed? Approved by whom? Posted how? | No void. A correction goes through a return, whose posting is off. |
| Q-SALE-05 | OPEN | Sales orders: partial delivery, editing a quote, an invoice before delivery or a deposit? | Full delivery only, no editing, the invoice after delivery. |
| Q-SALE-06 | OPEN | A discount on the whole invoice or order, not only on a line. | Line discounts at the cashier only; none on sales orders. Related to Q-ERP-06. |
| Q-SALE-07 | OPEN | Card fees and bank settlement for sales recorded as "card". | The full amount is posted to the bank. |
| Q-CUST-01 | OPEN | Who may add a customer, and from where? | Whoever holds one of `CUSTOMER_WRITERS` (`booking.manage`, `crm.manage`, `pos.sell`, `sales.manage`), from the customers page, the cashier and the bookings setup. |
| Q-CUST-02 | OPEN | Customer identity (the phone?) and duplicates: block, warn or merge? Who may edit or merge? | No duplicate check on the customers page. No editing or merging. |
| Q-CUST-03 | OPEN | A credit limit for a customer on credit sales. | None. |
| Q-CUST-04 | OPEN | A customer's history and balance outside CRM. | The shared page shows name and phone. Receivables are in the ERP's reports. The timeline stays in CRM (deferred). |
| Q-SEC-04 | OPEN | Password recovery without a mail service (mail is off by default in production). | No manual link, unlike invitations. |
| Q-ERP-08 | OPEN | When a trial ends, adding a branch, a member or a reading is refused. Is that intended? | `plans/service.ts` refuses. |
| Q-STORE-03 | CLOSED 2026-11-13 (fix) | Publishing or withdrawing a store product: any branch, or the shipping branch? | The shipping branch, like the rest of the store. Test: `tests/two-systems.test.ts`. |

## Questions from the reorganization checkpoint (D-REORG-001..003, 2026-11-13)

The checkpoint's own questions, with what the work since then has shown. Nothing is decided here.

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-REORG-01 | OPEN | How does the earlier direction "the whole platform in V1" (`LAFTA_PROJECT_CONTEXT_FULL_V1.md`) relate to the two-system priority (D-REORG-002, D-SCOPE-001)? And does D-REORG-002's "do not disable shared code before review" allow closing the deferred products, as D-SCOPE-003 asked later that day? | Both texts are kept. The deferred products are closed reversibly after the dependency review; nothing is deleted or moved. |
| Q-REORG-02 | OPEN | Which Booking and ERP parts are reused, refactored or replaced? | Evidence: `docs/reports/2026-11-13/LAFTA_PHASE1_BOOKING_ERP_REVIEW.md`. Everything there was kept; only confirmed bugs were fixed. |
| Q-DESIGN-02 | OPEN | Exact design tokens (colours, typefaces, geometry), RTL and LTR behaviour, accessibility targets, and screen-by-screen approval (D-REORG-003). | The design system is built as PROPOSED tokens from the pictures and is reviewed on its own PR. |
| Q-CI-03 | UNKNOWN | Are GitHub CI and branch protection on `main` active and green? | Not readable from the working machine: there is no GitHub CLI, and the tool's permission check refused reading the stored GitHub login for the API. The founder opens the PRs and reads CI on GitHub. |

## Questions after the design system's first version (2026-11-13)

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-DESIGN-03 | OPEN | The navigation and wording of the new look: the ERP's sections in the side menu (instead of a list inside the ERP), notifications only in the top bar, the main quick action in the top bar, the low-stock card on the dashboard, and the heading «ابدأ شغلك في لفتة بسهولة» while the first-run steps show. | Built as described in the Decisions Log (implementation checkpoint, design system), reviewable on its own PR. |
| Q-DESIGN-04 | CLOSED 2026-11-13 (applied) | LAFTA's final logo files. | The founder's pack V2 is applied in the app and on the site from its transparent PNGs (the auto-traced SVGs are not used); the drawn approximations are removed. See `docs/design/LAFTA_DESIGN_SYSTEM.md`, «Logo». |

## Questions from the simple shop (2026-11-14, checkpoint V5)

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-TAX-01 | OPEN (legal review before real invoicing) | The Egyptian VAT rules LAFTA must follow: who must register (the threshold and its exceptions), exempt and schedule goods, what a non-registered seller's document may and must say, receipt versus tax invoice, the e-invoice and e-receipt duties. | A company states its own status; LAFTA decides nothing from turnover. Not registered: no VAT on sales. Registered: the item's rate, prefilled from the company's default (14%) and editable. Documents are internal commercial documents, not accredited e-invoices. |
| Q-TAX-02 | OPEN | What happens when a company's VAT status changes during a period (dates, returns of older sales)? (2026-11-14: existing companies are no longer marked `registered` by the migration; they start as `unknown` like new ones.) | Only later documents follow a change; a return uses the original line's tax. |
| Q-POS-SHIFT-01 | OPEN | Should the first «بيع» open the shift by itself with an empty drawer? | No: the seller presses «ابدأ البيع» with the cash in the drawer (default 0), so the drawer count at closing stays true. |
| Q-ITEM-COST-01 | OPEN | Is the reference purchase price ever updated by the app (last purchase price), and is opening stock's entry against «فروق الجرد» the account the accountant wants (or an opening-balance equity account)? | The reference price is only what the owner typed. Opening stock uses the existing count and its existing accounts. |
| Q-ERP-BAL-01 | OPEN | «فلوس علينا»: supplier bills only, or also expenses, other creditors, loans, staff advances? | Not built yet. |
| Q-ERP-BAL-02 | OPEN | Balances for the company, per branch, or both? | Not built yet. |
| Q-ERP-BAL-03 | OPEN | Who sees totals, sees each counterparty, collects, pays, corrects? | Existing permissions apply. |
| Q-ERP-BAL-04 | OPEN | What identifies a credit customer at the least (name, phone)? Duplicates, due dates, disputes? | Not built yet. |
| Q-IMPORT-01 | OPEN | Import: formats beyond XLSX and CSV; what is unique (code, barcode, name); an existing item with another price; opening stock in the same step or apart. | Not built yet. |
| Q-CLEAN-01 | OPEN | Which local test companies and accounts may be deleted, and which operator stays. | Nothing deleted. A new empty test database (`lafta_acceptance_erp`) is used instead until the list is confirmed. |

## Questions after the founder's review of phase 1 (2026-11-14, checkpoint V6)

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-OPENING-ENTRY-01 | PARTLY CLOSED 2026-11-14 (defect fixed; accountant's decisions still open) | Opening stock credited «فروقات الجرد» (5103), an expense account, so the whole opening stock showed as a gain. Basis of the fix: goods owned before the books began are an asset whose other side is equity, not income (double entry: Dr inventory / Cr an opening-balance equity account); it reaches the income statement only as cost of goods sold when sold. Still to decide with an accountant: (1) what the balance of «أرصدة افتتاحية» (3102) finally becomes: moved to «رأس المال» (3101), kept as is, or split, since stock bought on credit and not yet paid is owed to a supplier (a payable), not capital; (2) the date of the opening entry (today, or a chosen opening date before the first sale); (3) other opening balances (cash, bank, customers, suppliers) through the same account, and whether a company may correct an opening balance after sales exist; (4) the entries posted before the fix on test companies (credit on 5103): reclassify with one entry Dr 5103 / Cr 3102, or leave. | `addOpeningStock` posts Dr 1301 / Cr 3102 (equity), once per item and stock place, only while the place has none of the item. 3102 is a holding account an accountant can reclassify with one journal entry. No earlier entry was changed. |
| Q-STOCK-EST-01 | OPEN | The stock page's estimate is (stock on hand × today's sale price) − the stock's recorded cost. Is that the figure the owner should see, and under which name? | Shown as «فرق متوقع (تقديري)», with «مش صافي ربح». No realized margin is shown there. |
| Q-PURCHASE-SIMPLE-01 | OPEN (proposal) | A one-step «اشتريت بضاعة»: supplier, items, quantities, cost, and what was paid now. It can be built from the steps that exist, in one transaction and with their own entries: order, approval, receipt (stock in at cost), supplier bill (payable), and an optional payment. Decisions it needs: may one person do order + approval in one step (today they are two permissions); is a supplier's bill number required; does the bill carry the supplier's tax for a shop that is not VAT-registered (then the tax is part of the cost, not recoverable input tax). | Not built. The purchases page is unchanged. |
| Q-CLEAN-01 | PARTLY CLOSED 2026-11-14 | See the decisions log. Still open: the two companies of 2026-11-07 in `lafta`, and the three «محل فحص» companies in `lafta_acceptance_erp`. | Kept. |
| Q-RATE-01 | OPEN | Is 5 new accounts per address per hour the right sign-up limit for production? Several owners behind one shared address (an office, a mobile carrier's shared address) count together, and the fixed clock-hour window allows up to 10 in a short time across the hour's edge. Whether to add a limit that does not depend on the address is part of the same question. | Unchanged: 5 per address per clock hour (`LIMITS.signupIp`). Browser checks prepare their extra company in their own database instead of signing up again. |

## ERP phase 2 (2026-11-14)

Legal and tax points are release gates for a qualified accountant or lawyer, not questions of taste for the founder (P2-OP-01, P2-OP-03).

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-P2-TAX-01 | OPEN (release gate) | For a VAT-registered company: is VAT on a sale on credit due at issue (as posted now) in every case, and what must the document carry to be a tax invoice? ETA e-invoice and e-receipt duties per company. | VAT is posted at issue with the sale, by the company's own status; no rate is assumed. Every document says it is internal and not an official e-invoice. No ETA submission exists or is claimed. |
| Q-P2-CREDIT-LIMIT-01 | OPEN | Is there a limit on what one customer may owe, or on how long? | No limit. The owner sees what each customer owes in the debts list. |
| Q-P2-DUE-01 | OPEN | Default payment term when no due date is given. | None is invented: the invoice has no due date, and collections use the issue date for ordering only (PH2-COL-DUE-FALLBACK-03). |
| Q-P2-ROLE-01 | OPEN | Which system roles hold `sale.credit` by default. | Owner and admin. Branch manager, cashier and accountant do not; the owner gives it person by person. |
| Q-P2-RETURN-CREDIT-01 | CLOSED 2026-11-14 (slice E) | Return of a sale on credit. | It settles the debt of its invoice first; the rest is owed back (refund, or purchase credit with consent). |
| Q-P2-OFFLINE-01 | OPEN (architecture gate) | Trusted branch-local approval and offline collection (P2-OP-02, LOCAL-BRANCH-INDEPENDENCE). | Not built. Every sale, payment and approval needs the server; nothing is queued in the browser. |
| Q-LOCAL-03 | OPEN | While disconnected, does each branch own its stock, calendar and sales, with company reports delayed? | Not built. |
| Q-P2-COLLECT-BRANCH-01 | OPEN (V9 question 5) | May one branch collect another branch's invoices of the same customer in one receipt? | No: one receipt, one branch; the collector needs `payment.collect` in that branch. |
| Q-P2-COLLECT-TIE-01 | PROPOSED | The last tie-break of the suggested order when due date and issue date are equal. | Invoice number, then id, in plain character order. |
| Q-P2-RECEIPT-REVERSE-01 | BUILT (P2-R-06); defaults PROPOSED | Correcting a wrong receipt (wrong customer, wrong amount). Who may reverse; what happens when the till's shift is already counted, the kept credit was used, or money was since owed back. | A linked reversal by `receipt.reverse` (owner only), once per receipt. The three cases are refused and go to the accountant as a manual entry; no screen for that review exists beyond the journal. |
| Q-P2-CREDIT-REFUND-01 | OPEN (legal gate; slice E for the mechanics) | When must purchase credit go back as money (a mistaken receipt, a right the law gives, a customer who leaves)? | No cash-out exists. A statutory refund belongs to the returns flow (slice E), not to this credit. |
| Q-P2-CREDIT-BRANCH-01 | OPEN | Is a customer's purchase credit usable in every branch of the company? | Yes: one balance per customer in the company; each addition and use records its branch. To be revisited with the offline branch design (Q-LOCAL-03). |
| Q-P2-CREDIT-CONSENT-01 | PROPOSED | The exact words of the customer's agreement and how it is evidenced. | A ticked box by the collector, with fixed Arabic words stored on the receipt and printed on it; no signature is captured. |
| Q-P2-APPROVER-01 | PROPOSED | Who may approve a one-off request. | Someone else than the requester who manages the till in that branch (`pos.manage`) and holds, in that branch, every right the operation needs. So a branch manager approves a collection but not a credit sale until the owner gives them `sale.credit`. |
| Q-P2-APPROVAL-TTL-01 | PROPOSED | How long a request waits and how long an approval may be used. | 30 minutes to decide, 15 minutes to use (`REQUEST_MINUTES`, `APPROVAL_MINUTES`). |
| Q-P2-APPROVAL-SCOPE-01 | OPEN | Approvals for other operations (a return, a void, a discount beyond a limit, monetary thresholds). | Only: a sale on credit, a first payment, using a customer's purchase credit, and one payment on one invoice. Returns and voids come with slice E. |
| Q-P2-RETURN-LEGAL-01 | OPEN (release gate: accountant and lawyer) | Egyptian rules for credit notes on tax documents, the return window and its exceptions, and which refunds may not be replaced by store credit. | Posting returns stays closed for every company until the platform records the approval of its return policy (founder + accountant). The window is each company's own setting; a refund is always available for what is owed back, and store credit needs the customer's ticked agreement. No ETA credit note is issued or claimed. |
| Q-P2-RETURN-COST-01 | OPEN (accountant) | Value of returned goods, discounts and tax on a partial return. | The original price, discount, tax and cost of the line, in proportion to the quantity returned (as the module did before). |
| Q-P2-VOID-NOGOODS-01 | PARTLY BUILT (P2-R-01); the rest OPEN | Cancelling an issued invoice when the goods did not come back, or correcting an invoice's data with no goods returned. | Built for the invoice of a cashier sale on credit: cancel when the goods never left the shop; reduce the value when they stay with the customer. NOT built and refused: order and booking invoices; the wrong customer with goods delivered (needs a re-invoice that moves no stock); a correction together with a return. |
| Q-P2-REFUND-TENDER-01 | OPEN (provider gate) | Refunding to the original card or wallet, fees and delays. | Not built. Money collected by card is not given back from here at all: the refund of a return and the correction of an invoice are refused whole (`refund_back_provider`, `adjust_back_provider`). No payment provider is called and no bank entry stands in for a refund. |
| Q-P2-DISCOUNT-SCOPE-01 | OPEN | Does a customer's fixed discount also apply to quotes and sales orders, to some items only, or with a ceiling? | Cashier sales only, every item, any rate from 0 to 100%. Quotes and orders are priced as before. |
| Q-P2-PDF-01 | OPEN | Is a PDF file made on the server needed (to send by e-mail or WhatsApp), or is the browser's «Save as PDF» enough? | The browser's print and «Save as PDF». No server-made PDF and no sending. |
| Q-P2-BRAND-01 | OPEN | More of the shop's identity on documents (address per branch exists; phone, tax number, a footer line). | The shop's name, the branch and its address, and the optional logo. A tax number is not printed: the document is not a tax invoice (Q-P2-TAX-01). |
| Q-P2-ADJUST-ACCOUNT-01 | OPEN (accountant gate) | Which account a correction of an invoice debits, and how its tax is worked out. | «مبيعات» directly (not «مردودات المبيعات»); the invoice's own tax in proportion to the amount. Mixed tax rates on one invoice need the accountant. |
| Q-P2-ADJUST-WHO-01 | OPEN | Who may cancel or correct an invoice and who may reverse a receipt; whether a second person must approve. | Two separate permissions, `invoice.adjust` and `receipt.reverse`, owner only, no second person. The owner can give either to a member by exception. |
| Q-P2-REFUND-SAFE-01 | OPEN | Paying a cash refund from a cash safe outside the tills, with its own named source and movement. | Not built. Cash goes back only to the till it was put in (that till's open drawer), for a return and for a correction alike; cash collected outside a till is refused (`refund_back_no_till`, `adjust_back_no_till`) and never becomes a transfer. The books have one cash account; a drawer is a shift's figure, not an account. |
| Q-P2-DRAFT-TTL-01 | PART CONFIRMED 2026-11-15 (D-P2-DRAFT-CAP-001: 20 drafts, 24 hours from the last save); the rest OPEN | How long a saved sale draft stays, how many a seller may keep, whether a manager may see or take over a seller's drafts, and whether old rows are purged. | 24 hours from the last save; 20 per seller; only its seller; rows kept forever. |
| Q-P2-LEGACY-LOGO-01 | OPEN | Documents issued before logos were kept with each document (before migration 0036). | They show today's logo with a line saying so. They are not stamped afterwards. |
| Q-P2-BACK-ORDER-01 | CONFIRMED 2026-11-15 (D-P2-BACK-ORDER-001) | Which collections money goes back from when less than everything is given back. | Newest first, each by its own original way of paying; on the same instant, purchase credit before money. One rule for returns and corrections (`billing/money-back.ts`). |
| Q-P2-BACK-CREDIT-01 | CONFIRMED 2026-11-15 (D-P2-CREDIT-CONSENT-001) | May money owed back be left as the customer's purchase credit instead of going back the way it came? | Only by the customer's own choice with their agreement recorded; never imposed in place of a refund that is due. No other cross-method form exists in the forms or the services. |
| Q-P2-BACK-TRANSFER-01 | OPEN (how it is proven beyond the person's word) | How a transfer back to a customer is proven. | The person confirms they made it at the bank and writes the bank's reference; both, and their name, are kept. The reference is recorded ONCE per company and bank account (`bank_refund_transfers`): the same transfer cannot be recorded for a second refund or correction. The platform makes and verifies no transfer. |
| Q-P2-TRANSFER-REF-01 | OPEN | What a bank reference may contain, and when two are the same transfer. | Accepted: Latin letters, digits (Latin, Arabic-Indic, Persian), the ordinary space and `- / _ . : #`; at least 3 letters or digits; at most 100 characters. Anything else, including hidden or format characters (soft hyphen, zero-width, direction marks), unusual spaces and look-alike dashes, is refused, never dropped (`transfer_ref_invalid`). Same transfer: same company and bank account, and the same text once ordinary spaces, digit script and letter case are ignored; punctuation is kept. Decided by the database (`app_transfer_ref_problem`, `app_transfer_ref_match_key`, migration 0043). |
| Q-P2-TRANSFER-ALLOC-01 | DEFERRED | One bank transfer that pays back several documents (two returns, or a return and a correction), or several refunds of one return. | Not built: the second use of the reference is refused (`transfer_ref_used`). It needs one bank movement with explicit allocations and a preserved total, as a feature of its own. |
| Q-P2-BANK-RECON-01 | OPEN (production gate) | Matching recorded transfers back against the bank statement. | Not built. A recorded reference is what a person wrote, not proof of a transfer. References repeated before migration 0042 are listed for manual review (`bank_refund_reference_conflicts`, the treasury page); nothing is merged or deleted. |
| Q-P2-BACK-CARD-01 | OPEN (provider gate) | Giving back money collected by card, on a correction or a return. | Refused whole (`adjust_back_provider`, `refund_back_provider`); the customer may choose purchase credit, or the accountant handles it. No provider is called and no bank entry stands in for a refund. |
| Q-P2-DRAFT-TILL-01 | CONFIRMED 2026-11-15 (D-P2-DRAFT-TILL-001) | May a saved sale draft be continued at another till? | No: at the till and branch it was saved at, on that till's open shift. |

## After the acceptance of phase 2 (2026-11-16)

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-ACCESS-WAIT-01 | PROPOSED | How long an operation or a change of access may wait for the company's access lock. | 5000 ms (`LAFTA_ACCESS_WAIT_MS`), then `503 access_busy` with nothing written. Measured only on the development machine. |
| Q-ACCESS-TIME-01 | PROPOSED | The moment that decides a right or an approval that ends by time. | The decision point (the clock after the access lock): what ended before it never counts; what was valid at it stands for that operation. |
| Q-DEMO-01 | OPEN (founder) | Which company is the viewing demo for phase 3, and in which database. | `lafta_acceptance_demo` has no company today (one user). Nothing is created or reset without the founder's word. |
| Q-NAVALUX-01 | OPEN (founder) | When the founder's Navalux company (port 3400, Phase 1 code, its own database) moves to the merged code. | It stays on Phase 1 code and its 29 migrations. A copy upgraded to 48 kept every money figure. |
| Q-CLEANUP-01 | OPEN (founder) | Which QA databases, worktrees, branches and logs are deleted. | Nothing is deleted; the inventory of 2026-11-16 waits for the founder's list. |

## ERP phase 3, wave 1 — import (2026-11-17)

| ID | Status | Question | What the code does until it is decided |
|---|---|---|---|
| Q-P3-UNIT-01 | OPEN (founder) | How a packaging unit relates to the selling unit (a carton of 12), its price, and selling by such a barcode. | A barcode's unit is a label only: no conversion, no price, no stock effect; the cashier does not read barcodes. |
| Q-P3-CODES-01 | PROPOSED | Are a SKU and a barcode one code space? | Yes within a company: the item form calls the SKU «الكود أو الباركود», so a code matches either; a code is never given to a second item. |
| Q-P3-OWNER-01 | PROPOSED | Who may see and act on an import batch. | Only the person who uploaded it; anyone else gets «not found». |
| Q-P3-PERM-01 | PROPOSED | Which rights import, update and approve. | The screens' own: items `inventory.manage` (+ `price.manage` to change a price), suppliers `purchase.manage`, customers `sales.manage` (`IMPORT_CUSTOMER_WRITERS`: the owner, an admin, a branch manager; a cashier or a receptionist adds one customer at a time, never a file, and keeps their menu). No new permission. |
| Q-P3-FIELDS-01 | PROPOSED | Which fields of an existing record an import may change; field-by-field choice. | Items: name, sale price, reference cost, tax rate (VAT-registered only), new barcodes; never unit, kind, SKU, stock. Customers: name, phone, e-mail; suppliers: name, phone, tax id. Whole row only. |
| Q-P3-LIMITS-01 | PROPOSED | File size, rows, columns, chunk size. | 5 MB, 20,000 rows, 60 columns, 1,000 characters a cell, 100 rows per import transaction, ~20 s per request. |
| Q-P3-RETENTION-01 | OPEN | How long imported rows (names, phones) are kept, and who may delete a batch. | The raw file is not kept; rows are kept; no deletion yet. |
| Q-P3-LEGACY-01 | OPEN | Which legacy systems' exports are supported first. | Any export saved as CSV or XLSX; old `.xls` refused with a message; no vendor connector. |
| Q-P3-ENCODING-01 | PROPOSED | Encodings of CSV files. | UTF-8 (with or without BOM) and UTF-16 by their mark; valid UTF-8 that is not double-encoded is taken as UTF-8; anything else is shown to the person in UTF-8 and Windows Arabic (1256) with the first rows of each, and read only in the encoding they choose; never guessed, never repaired. A workbook with more than one sheet of data waits for the person's choice of sheet. |
| Q-P3-KIND-01 | PROPOSED | How the kind of a file (items, customers, suppliers) is known. | Suggested from column-name signals only when one kind has them; a name or a phone alone suggests nothing; always confirmed by the person before any check; a suggestion outside the person's rights is not offered. |
