> **CURRENT APPROVAL UPDATE — 2026-11-09:** D-COST-001 CONFIRMED. For detail see appended entry and `LAFTA_ZERO_ADDITIONAL_COST_POLICY.md`. Prior 53 D-ORG confirmations unchanged. Historical approval counters below refer to their original dates.
> **APPROVAL UPDATE — 2026-11-09 (later):** D-COST-003 (OCR quota renewal on the 1st of each calendar month, no carry-over) is **CONFIRMED**. Quota amounts are NOT approved. All earlier decisions unchanged; see the entry at the end of this file.
> **APPROVAL UPDATE — 2026-11-09 (later):** D-COST-002 (OCR quota accounting policy) is **CONFIRMED** under D-COST-001. All earlier decisions stay unchanged. See the D-COST-002 entry at the end of this file.
> **APPROVAL UPDATE — 2026-11-09 (evening):** D-UX-ADAPT-001 (the company dashboard adapts to the company's activities, enabled products, the viewer's role and permissions, and the branches they may see) is **CONFIRMED** as a principle. The final visual design is NOT approved (Q-UX-03 stays OPEN). All earlier decisions unchanged; see the entry at the end of this file.
> **APPROVAL UPDATE — 2026-11-10:** D-REPORT-SCOPE-001 (a person sees analytics and reports only for the branches where they hold `reports.view`; company-wide `reports.view` gives the company total) is **CONFIRMED**. Figures that carry no branch are withheld from branch-limited viewers and listed as BLOCKED. All earlier decisions unchanged; see the entry at the end of this file.

# LAFTA — Decisions Log
**Current authoritative checkpoint (Discovery Expansion 6.0, 2026-11-07):** D-ORG-001..053 CONFIRMED (53 founder-approved). D-ORG-054 remains OPEN in historical discussion and has a PROPOSED recommended answer in appended pack. Plus 86 additional PROPOSED recommendations, **zero new approvals**. All older current/latest headings are historical snapshots.

**Current authoritative checkpoint:** D-ORG-001..053 CONFIRMED (53 decisions); D-ORG-054 OPEN. Earlier OPEN references remain only as historical analysis.
**Version:** Discovery 5.1 · 2026-11-07  
**Evidence:** `LAFTA_PROJECT_CONTEXT.md`, §2.7. This file records the founder's previously explicit YES; rationales below are product implications/inferences, **not verbatim past founder reasoning**.

## D-ORG-001 — Multiple digital products per organization
- **Status:** CONFIRMED (approved before this session)
- **Decision:** One organization may own more than one digital product, e.g., booking + website + online store + custom platform.
- **Product rationale (inferred):** Avoid forcing users to create separate companies for different digital experiences and support an expandable ecosystem.
- **Consequences:** Products share organization ownership; product-specific settings and permissions need analysis.
- **Not decided:** Shared data, billing, cross-product integrations, product lifecycle, MVP sequence.

## D-ORG-002 — Primary and secondary business activities
- **Status:** CONFIRMED (approved before this session)
- **Decision:** One organization has one primary business activity and can have multiple secondary business activities.
- **Product rationale (inferred):** Useful for business-first onboarding and recommendations while supporting multi-activity businesses.
- **Consequences:** Organization-level activity classification should not be confused with digital product type or branch coverage.
- **Not decided:** Taxonomy, activity editing, branch activity availability, industry restrictions.

## D-ORG-003 — Unified organization dashboard and separate product management
- **Status:** CONFIRMED (approved before this session)
- **Decision:** Each digital product has its own settings and management area, with a unified organization dashboard.
- **Product rationale (inferred):** Preserve product-specific control while maintaining an organization-wide overview.
- **Consequences:** Need permissions and reporting scope; dashboard content and allowed actions not established.
- **Not decided:** Widgets/KPIs, quick actions, access control, navigation, aggregation method.

## D-ORG-004 — Branch relationship to organization
- **Status:** CONFIRMED — approved explicitly by founder on 2026-11-07.
- **Decision:** A branch is an operational unit subordinate to its organization; by default it is **not** a separate organization. The organization remains the parent of branches.
- **Approval evidence:** Founder: «أوافق على القرار D-ORG-004: الفروع وحدات تشغيلية تابعة للشركة وليست شركات مستقلة افتراضيًا.»
- **Product rationale (analysis, not verbatim founder rationale):** Supports unified management, avoids duplicating organization accounts for ordinary branches, and allows future branch-level operations with centralized oversight.
- **Implications:** Organization → Branch is an approved structural relationship. A branch must not silently become an independent organization. Branch ownership does not itself approve shared inventory, automatic access, reporting, or a product-to-branch assignment.
- **Explicitly not decided:** Whether branches are optional/required, physical vs operational branch definition, how many branches, branch-specific permissions, shared products, statuses and closure, legally independent franchises, whether Organization is exactly identical to a technical Tenant.

## D-ORG-005 — Optional branches per organization
- **Status:** CONFIRMED — approved explicitly by founder on 2026-11-07.
- **Decision:** An organization can have **zero or more branches (0..N)**. Creating a branch is not a prerequisite for establishing an organization.
- **Approval evidence:** Founder: «أوافق على D-ORG-005: الفروع اختيارية، والشركة ممكن يكون عندها صفر أو أكثر من الفروع.»
- **Product rationale (analysis, not verbatim founder rationale):** Supports online-only organizations and avoids invented or meaningless default branches while retaining a branch model for businesses that need it.
- **Consequences:** Organization onboarding cannot universally require a branch. Product-specific operational flows may need a branch, location, resource or fulfillment origin, but such requirements must be analyzed separately.
- **Explicitly not decided:** Whether a branch is automatically created in any optional workflow, branch-specific role/access model, physical location definitions, lifecycle/statuses, which products require branches, or cross-branch product scope.

## D-ORG-006 — Relationship between digital products and branches
- **Status:** CONFIRMED — approved explicitly by founder on 2026-11-07.
- **Decision:** A digital product is owned by its organization and may work with no branches, cover one branch, or serve multiple branches according to the product's nature.
- **Approval evidence:** Founder: «أوافق على D-ORG-006: المنتج الرقمي مملوك للشركة وممكن يشتغل بدون فروع أو يخدم فرعًا أو عدة فروع حسب نوعه.»
- **Product rationale (analysis, not verbatim founder rationale):** Enables organization-level experiences and multi-branch operations with a shared product instead of mandatory duplicate instances, compatible with D-ORG-001, 004 and 005.
- **Consequences:** Branches are optional scopes of a product, not the owning organization. A product's management area remains product-specific under D-ORG-003.
- **Explicitly not decided:** Which products are branch-aware, actual branch assignment defaults, prices, resources, stocks, users/permissions, customer identity, closing/reassigning a branch, product lifecycle, or MVP scope.

## D-ORG-007 — Explicit branch-to-product assignment
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** When a new branch is added, its inclusion in any existing digital product requires **explicit selection/assignment**. It is **not automatically attached** to existing products.
- **Approval evidence:** Founder: «أوافق على D-ORG-007: ربط أي فرع جديد بالمنتجات الرقمية الموجودة يتم باختيار صريح، وليس تلقائيًا. وثّق القرار ونكمل.»
- **Product rationale (analysis, not verbatim founder rationale):** Avoids unexpectedly including a new branch in products not configured to serve it; supports deliberate product coverage and operational readiness.
- **Consequences:** Creating a branch and assigning it to an existing product are distinct user actions. The assigned products of a branch need a discernible management flow. Products without branch requirements continue to work at organization level.
- **Explicitly not decided:** Who may assign/detach a branch; whether assignment immediately exposes it to customers; whether a draft/disabled state is needed; what information/readiness is required; how to remove links when bookings/orders exist; whether bulk assignment is supported; whether newly created products select existing branches by default.

## D-ORG-008 — Separate customer activation after branch assignment
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** Assigning a branch to a digital product is an administrative link only; it **does not** make the branch available to customers. Customer-facing activation is a distinct step.
- **Approval evidence:** Founder: «أوافق على D-ORG-008: ربط الفرع بالمنتج إداريًا لا يعني إتاحته للعملاء، والتفعيل خطوة مستقلة. وثّق القرار ونكمل.»
- **Product rationale (analysis, not a founder quote):** Avoid exposing an incomplete branch to customers, while allowing staff to prepare operations in advance.
- **Consequences:** Organization branch existence, product assignment, and customer-facing activation are distinct concepts; customer experience must not rely on assignment alone to imply visibility.
- **Explicitly not decided:** Mandatory readiness requirements, role able to activate, activation UI/status taxonomy, visibility vs booking/transaction eligibility, applicability to internal-only products, deactivation/pause behavior, handling in-flight bookings/orders, MVP inclusion.

## D-ORG-009 — Product-specific readiness checks before customer activation
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** Customer-facing activation of an assigned branch requires meeting **essential readiness requirements**, which **differ by digital product type**. Missing nonessential settings generate **warnings**, not hard blockers.
- **Approval evidence:** Founder: «أوافق على D-ORG-009: تفعيل الفرع للعملاء يتطلب استيفاء شروط جاهزية أساسية تختلف حسب نوع المنتج، مع تحذيرات للإعدادات غير الضرورية. وثّق القرار ونكمل.»
- **Product rationale (analysis, not a founder quote):** Prevent customer-facing flows from going live in a materially unusable state without making decorative/noncritical setup an unnecessary obstacle.
- **Consequences:** Activation is evaluated for the relevant product/branch context; a failed critical check blocks activation, while a noncritical gap remains visible as a warning. This extends D-ORG-007/008, rather than requiring branches for products that operate without branches.
- **Explicitly not decided:** Which checks are mandatory per product; how checks are displayed; who can activate or override (no override approved); what happens when readiness is lost after activation; whether warning acknowledgment is required; checks for internal-only products; alerting, revalidation frequency, live bookings/orders, MVP scope.

## D-ORG-010 — Loss of essential readiness after customer activation
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** If an already customer-active branch loses an essential product-specific readiness condition, **prevent only the affected new operations**, notify the responsible administrator, and **preserve existing commitments until explicitly handled**. Do not automatically disable unrelated healthy operations or cancel/delete existing commitments.
- **Approval evidence:** Founder: «أوافق على D-ORG-010: عند فقدان شرط جاهزية أساسي بعد التفعيل، نمنع العمليات الجديدة المتأثرة فقط، وننبّه المسؤول، ونحافظ على الالتزامات القائمة لحين التعامل معها. وثّق القرار ونكمل.»
- **Product rationale (analysis, not verbatim founder rationale):** Limit harm to customer-facing operations without blanket disruption; retain traceability and obligations already accepted.
- **Consequences:** New-action eligibility is distinct from existing transaction status and from branch-wide publication. An affected operation cannot accept new commitments until relevant readiness is restored; impacted commitments require follow-up, not silent cancellation. Alerting is a confirmed requirement in principle, not a finalized channel/escalation design.
- **Explicitly not decided:** Detection triggers and frequency, granular affected-operation boundaries, customer display, rollback/recovery, notification recipients/channels, handling existing reservations/orders/refunds, override, responsible roles, exact status taxonomy, MVP scope.

## D-ORG-011 — Human review of affected existing commitments
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** Existing bookings, orders, or other accepted commitments impacted by an operational disruption are reviewed by an **authorized person** before deciding on the appropriate resolution. **No automatic transfer, rescheduling, or cancellation** of those commitments occurs solely because of the disruption.
- **Approval evidence:** Founder: «أوافق على D-ORG-011: الالتزامات القائمة المتأثرة بالتعطل تخضع لمراجعة بشرية من شخص مخوّل، ولا يحدث نقل أو إعادة جدولة أو إلغاء تلقائي. وثّق القرار ونكمل.»
- **Product rationale (analysis, not a verbatim founder rationale):** Preserve customer promises and prevent unintended changes when suitable alternatives, refund implications, and customer consent vary by product and incident.
- **Consequences:** Distinguish incident detection and protecting new actions (D-ORG-010) from reviewing preexisting commitments (D-ORG-011). Preserve original commitments and make a human-authorized decision before changes. This does not implicitly approve any particular role, resolution action, notification channel, timeline, refund policy or customer consent policy.
- **Explicitly not decided:** Identity of authorized reviewer; whether reviewers are assigned by organization, branch, product or combination; escalation when no reviewer is available; customer participation/consent; what actions they can approve; audit trail requirements; timing; notifications; payment/refund life cycles; any future automation.

## D-ORG-012 — Scope of authority for reviewing affected commitments
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** Review authority for affected commitments is limited to the authorized **product and branch scopes where a branch exists**, with oversight possible for appropriately authorized organization-level people. For branchless products, the relevant scope is product/organization.
- **Approval evidence:** Founder: «أوافق على D-ORG-012: صلاحية مراجعة الالتزامات المتأثرة تكون محددة بنطاق المنتج والفرع عند وجود فرع، مع إمكانية إشراف مخوّل على مستوى الشركة. وثّق القرار ونكمل.»
- **Product rationale (analysis, not verbatim founder reasoning):** Constrains access to the correct operational context, prevents unintended cross-branch or cross-product exposure, while allowing appropriately scoped centralized oversight.
- **Consequences:** Review access requires context checks, not just a job title. A reviewer assigned only to one branch/product must not gain access to unrelated branches/products. Review authority alone does not grant permission to approve or execute a cancellation, transfer, reschedule, payment adjustment or refund.
- **Explicitly not decided:** Final roles, how permission is granted/revoked, delegated coverage, escalation, whether review and execution permissions are separate, customer consent and financial authorization, audit rules, cross-organization support access, MVP implementation.

## D-ORG-013 — Separate permissions for reviewing and resolving affected commitments
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** **Review**, **propose**, **approve**, and **execute** are distinct permission types. They may be explicitly granted together to the same authorized person. This decision **does not impose dual approval or two different people** for every transaction.
- **Approval evidence:** Founder: «أوافق على D-ORG-013: المراجعة والاقتراح والموافقة والتنفيذ صلاحيات مستقلة، ويمكن جمعها لشخص واحد بتفويض صريح. ده لا يفرض موافقة مزدوجة على كل عملية. وثّق القرار ونكمل.»
- **Product rationale (analysis, not quoted founder reasoning):** Allows least-privilege access and sensible operational workflows for small businesses, without giving every reviewer power to change bookings, payments, or other commitments.
- **Consequences:** A user can be authorized to inspect or propose a remedy without executing it. Each step must be evaluated against the explicitly granted action and the applicable product/branch scope (D-ORG-012). One person may perform multiple steps if explicitly authorized; the rules for when approval is required remain OPEN.
- **Explicitly not decided:** Who grants/revokes permissions; exact roles and default templates; approval requirements/thresholds per action; refunds, customer consent, escalation; temporary access; audit-event details; MVP scope.

## D-ORG-014 — Editable role templates with explicitly scoped permissions
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** LAFTA provides **predefined role templates that can be customized**. Actual permissions are granted with explicit organization, product and (where applicable) branch scope, and modifications are performed only by an **authorized person**.
- **Approval evidence:** Founder: «أوافق على D-ORG-014: نعتمد قوالب أدوار جاهزة قابلة للتخصيص، مع صلاحيات محددة حسب نطاق الشركة والمنتج والفرع، والتعديل بواسطة شخص مخوّل. وثّق القرار ونكمل.»
- **Product rationale (analysis; not a quote from founder):** Helps small organizations start with understandable permissions while allowing different operational needs without overbroad, fixed access. Preserves the action-level distinction in D-ORG-013 and scope constraints in D-ORG-012.
- **Consequences:** A template's name alone must not be treated as a blanket grant to all products/branches; an authorized grant and applicable scope matter. A person may have multiple permissions via an explicitly customized role; no universal requirement for two-person approvals follows.
- **Explicitly not decided:** Whether customization edits a shared role for everyone or creates an independent copy; direct per-user overrides; predefined role names and defaults; who can grant/revoke or manage custom roles; permission inheritance, audit details, temporary access, cross-tenant support, MVP inclusion.

## D-ORG-015 — Immutable LAFTA templates and organization-owned reusable custom roles
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** Original LAFTA role templates remain unchanged. An organization can create reusable custom roles derived from those templates. When an authorized person edits a custom role, the changes affect employees assigned to that role **after the system displays the impact and the authorized person explicitly confirms the change**.
- **Approval evidence:** Founder: «أوافق على D-ORG-015: قوالب LAFTA الأصلية تفضل ثابتة، والشركة تقدر تنشئ منها أدوار مخصصة قابلة لإعادة الاستخدام، وتعديل الدور المخصص ينعكس على الموظفين المرتبطين به بعد إظهار تأثير التغيير والتأكيد عليه. وثّق القرار ونكمل.»
- **Product rationale (analysis, not a verbatim founder rationale):** Gives small organizations quick starting templates, prevents unintended modifications to platform defaults, and enables consistent role updates across staff while putting a confirmation checkpoint before potentially broad permission changes.
- **Consequences:** Distinguish platform role template from organization custom role and from employee role assignment. An edit-preview must show affected assignees and relevant permission/scope differences before confirmation. Existing users of the custom role receive the confirmed update; staff with other roles must not be changed by this edit. Changes still respect organization/product/branch scope (D-ORG-012/014), and review/propose/approve/execute remain independently grantable (D-ORG-013).
- **Explicitly not decided:** Whether an individual employee may get a per-person permission exception; the exact preview fields, notification behavior, change history/rollback, effective timing, active-session handling, whether role edits require additional approval, removal of users/roles, grant/revoke authority, default role catalog, MVP.

## D-ORG-016 — Individual permission exceptions alongside reusable roles
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** An employee may have **individual permission exceptions** in addition to their assigned shared/custom roles, provided their effective permissions are clearly visible and all grants respect authorized organization, product and (when applicable) branch scope.
- **Approval evidence:** Founder: «أوافق على D-ORG-016: نسمح باستثناءات صلاحيات فردية للموظفين بجانب الأدوار المشتركة، بشرط وضوح الصلاحيات الفعلية واحترام نطاق الشركة والمنتج والفرع. وثّق القرار ونكمل.»
- **Product rationale (analysis, not verbatim founder reasoning):** Accommodates different duties without proliferating almost-identical roles; retains clarity about who can actually do what and where.
- **Consequences:** Role permission sets and person-specific exceptions are distinct sources; an effective-permissions view must expose the resulting access and its applicable org/product/branch scope. Editing a shared custom role still follows D-ORG-015 impact preview/confirmation. Exception grants must not silently cross another organization's boundary or expand beyond the grantor's authority.
- **Explicitly not decided:** Precedence when an individual allow conflicts with a role-based deny (or vice versa); whether explicit deny exceptions are supported; direct-grant authority; expiry and emergency privileges; multiple-role interaction; audit/notifications; timing and session revocation; exact UX and MVP inclusion.

## D-ORG-017 — Explicit-deny precedence and deny-by-default
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** For the **same action and applicable scope**, an **explicit DENY** takes precedence over any ALLOW, regardless of whether the source is a role or an individual exception. When no valid applicable ALLOW exists, the action is denied by default (implicit denial).
- **Approval evidence:** Founder: «أوافق على D-ORG-017: المنع الصريح له الأولوية على السماح عند تعارض الصلاحيات على نفس الإجراء والنطاق، وغياب أي سماح صالح يعني عدم السماح. وثّق القرار ونكمل.»
- **Product rationale (analysis, not verbatim founder rationale):** Prevent accidental permission escalation from role-plus-exception combinations, while retaining a precise distinction between explicit denial and the absence of authorization.
- **Consequences:** Effective-permission explanations should distinguish ALLOW, explicit DENY, and implicit denial; action/scope context and organization-product-branch boundaries remain material. A valid individual ALLOW can authorize an otherwise ungranted action when no applicable explicit DENY exists and the grant is within authorized scope.
- **Explicitly not decided:** Exact scope-overlap/inheritance semantics (e.g., organization-wide ALLOW versus branch-specific DENY), multiple simultaneous roles, who can author an explicit DENY, protected platform controls, auditing and revocation timing, MVP inclusion.

## D-ORG-018 — Explicit scope coverage, without implicit inheritance
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** Extending an organization-level permission to digital products and branches must be **explicitly specified**. Broad delegation is supported, but its covered scope must be clearly stated. No implicit permission inheritance merely because a product or branch belongs to the organization.
- **Approval evidence:** Founder: «أوافق على D-ORG-018: امتداد الصلاحيات من الشركة للمنتجات والفروع يكون محددًا صراحة، مع السماح بتفويض واسع يحدد نطاق التغطية بوضوح، بدون وراثة ضمنية. وثّق القرار ونكمل.»
- **Product rationale (analysis, not a quote from founder):** Gives authorized organization leaders a usable broad-delegation option while reducing silent privilege expansion into unrelated products or branches and clarifying effective access.
- **Consequences:** An organization-scoped title or role alone cannot imply access to every product and branch. A valid permission must match the intended action, covered product/branch where relevant, and organization boundary. Explicit DENY remains higher priority than any applicable ALLOW (D-ORG-017). Product-to-branch coverage and customer activation remain separate from authorization (D-ORG-006/007/008).
- **Explicitly not decided:** Whether an expressly broad grant covers products/branches created **after** the grant, and whether that scope is dynamic or a snapshot; multiple simultaneous roles, direct grant/revoke authority, overlap UI, audit and timing, MVP inclusion.

## D-ORG-019 — Coverage of future products and branches under an existing explicit broad grant
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** For each explicitly broad delegation, the authorized grantor must state whether its covered products and branches are **those existing at grant time only** or **both existing and future products/branches**. The coverage and its impact must be clear when the grant is made. No implicit future inclusion is allowed.
- **Approval evidence:** Founder: «أوافق على D-ORG-019: عند منح تفويض واسع، المسؤول المخوّل يحدد صراحة هل يشمل المنتجات والفروع الحالية فقط أم الحالية والمستقبلية، مع توضيح نطاق التأثير. وثّق القرار ونكمل.»
- **Product rationale (analysis, not founder quotation):** Makes future access expansion intentional while preserving a usable broad delegation option; reduces accidental exposure of new business units or digital products.
- **Consequences:** Existing-only grants do not silently expand on new product/branch creation. Future-inclusive grants may encompass new resources only within the expressly named organization, action and resource category; explicit DENY still wins (D-ORG-017). A grant is not a branch-to-product assignment or customer activation (D-ORG-007/008). Show coverage clearly at grant time.
- **Explicitly not decided:** Whether a future-inclusive grant requires a notification, extra confirmation when each new resource appears, periodic review, expiration, who can issue such a grant, multiple-role overlap, execution-time permissions, MVP inclusion.

## D-ORG-020 — Notifications and recorded access expansion for future-inclusive grants
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** When an existing **explicit, future-inclusive** grant covers a newly created product or branch, the grant takes effect for that resource within its previously authorized scope **without an additional approval by default**. LAFTA must **notify authorized administrators** and **record the expansion of effective access for later review**.
- **Approval evidence:** Founder: «أوافق على D-ORG-020: التفويض الصريح الشامل للموارد المستقبلية يسري على الموارد الجديدة ضمن نطاقه، مع إشعار المسؤولين المخوّلين وتسجيل اتساع نطاق الوصول للمراجعة، بدون اشتراط موافقة جديدة افتراضيًا. وثّق القرار ونكمل.»
- **Product rationale (analysis, not verbatim founder reasoning):** Honor the deliberate future-resource authorization in D-ORG-019 without repetitive approval requests, while keeping widening access visible and traceable.
- **Consequences:** A future-inclusive grant applies only when action, organization, product/branch category, and any restrictions match. A *current-resources-only* grant does not expand (D-ORG-019). Explicit DENY takes priority (D-ORG-017); no implicit inheritance is introduced (D-ORG-018). Creating a branch still does **not** automatically assign it to a product (D-ORG-007) or activate it to customers (D-ORG-008). Notification and recorded expansion are mandatory concepts, but their UX and event metadata are not yet decided.
- **Explicitly not decided:** Who qualifies as the notification recipient, delivery channels, frequency/digest, retry and failure handling, event details and retention, time of permission availability, security-sensitive exceptions, periodic reviews, permission grant/revoke authority, MVP scope.

## D-ORG-021 — Explicit constrained permission-administration authority
- **Status:** CONFIRMED — founder approved explicitly on 2026-11-07.
- **Decision:** Granting, modifying and revoking permissions requires an **explicit administrative delegation** specifying which **permission types** and **organization/product/branch scopes** the administrator may manage. Administrators **cannot elevate their own privileges**. Sensitive permissions are subject to a separately authorized authority; its exact roles and procedures remain undecided.
- **Approval evidence (founder):** «أوافق على D-ORG-021: منح وتعديل وسحب الصلاحيات يكون ضمن تفويض إداري صريح يحدد أنواع الصلاحيات والنطاقات المسموح بإدارتها، بدون رفع الشخص صلاحيات نفسه، مع تخصيص سلطة مخوّلة للصلاحيات الحساسة. وثّق القرار ونكمل.»
- **Product rationale (analysis, not a founder quotation):** Avoid unchecked privilege escalation and over-broad delegation while allowing appropriately scoped administration in multi-branch, multi-product organizations.
- **Consequences:** Having authority to *administer* a defined permission is not necessarily identical to having authority to *perform* the underlying business action (e.g., administering a booking permission need not authorize the administrator to cancel bookings). A grant/role/individual-exception edit must stay within the administrator's explicit grant-management authority and organization/product/branch boundaries; self-elevation is prohibited. Role modifications still need impact preview and confirmation under D-ORG-015; explicit deny and no implicit inheritance still apply under D-ORG-017/018. D-ORG-020 audit/notification for future-inclusive expansion remains in force.
- **Explicitly not decided:** Who the initial/highest administrators are, sensitive permission catalog and approval mechanism, whether someone can revoke their own existing permissions without elevating them, whether a privileged administrator can remove the final administrator, emergency recovery, exact logging/notifications, role creation/deletion constraints, session invalidation, MVP scope.

## D-ORG-022 — Protect the final effective access administrator
- **Status:** CONFIRMED — founder approved explicitly on 2026-11-07.
- **Decision:** LAFTA must block removal/deactivation of the **last effective organization access administrator**, or revocation of their essential access-management authority, **unless a qualified replacement has been established and confirmed**. There must also be a **secure recovery path** for exceptional loss of access.
- **Approval evidence (founder):** «أوافق على D-ORG-022: LAFTA يمنع إزالة أو تعطيل آخر مسؤول إداري فعّال أو سحب صلاحيات إدارة الوصول الأساسية منه إلا بعد وجود بديل مؤهل ومؤكد، مع توفير مسار استعادة آمن للحالات الاستثنائية. وثّق القرار ونكمل.»
- **Product rationale (analysis, not founder quotation):** Prevent an organization from unintentionally losing all access administration while supporting single-founder companies, without forcing two administrators at all times.
- **Consequences:** This safeguard applies when deleting a user, deactivating an account, revoking a direct permission, removing a role, or editing a custom role if the result removes the final effective administrator. A merely invited or unverified replacement must not be silently treated as confirmed. Existing explicit administration scopes (D-ORG-021), no self-escalation, explicit-deny precedence (D-ORG-017), and role-edit impact confirmation (D-ORG-015) still apply. What counts as 'qualified and confirmed' remains to be defined.
- **Explicitly not decided:** Identity and organization-ownership evidence, whether the recovery path is self-service or involves authorized platform review, recovery-factor types, handling a compromised final admin, criteria and definition of effective administrator, break-glass limits, audit requirements, approval times, impersonation prevention, dedicated deployment edge cases, MVP inclusion.

## D-ORG-023 — Tiered recovery of organization access administration
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** LAFTA uses a **tiered recovery pathway** for exceptional loss of organization administrative access. Previously established and verified recovery means can restore access **only when sufficient** under a risk-appropriate policy. Cases involving elevated risk, disputed control/ownership, or unavailable/inadequate recovery evidence go to **secure, restricted-scope human review**. This is a recovery policy principle, not permission for unrestricted support access or automatic ownership transfer.
- **Approval evidence (founder):** «أوافق على D-ORG-023: نعتمد مسار استعادة متعدد المستويات، يعتمد على وسائل موثّقة مسبقًا عند كفايتها، ويحوّل الحالات عالية الخطورة أو المتنازع عليها أو فاقدة وسائل الإثبات إلى مراجعة بشرية آمنة ومحدودة الصلاحيات. وثّق القرار ونكمل.»
- **Product rationale (analysis; not a quotation from founder):** Enable a solo founder to recover without unnecessary human intervention where verified evidence is sufficient, while reducing account-takeover risk and constraining support intervention in ambiguous cases.
- **Consequences:** Recovery is a separate exceptional journey from normal permission administration (D-ORG-021), while preserving last-admin protections (D-ORG-022). Successful review must not silently grant unrestricted access. Recovery is sensitive to established evidence and must not rely solely on an unverified claimant. Define ownership verification, review scope, approvals, privacy, notices and records in later decisions.
- **Explicitly not decided:** Specific factors or evidence thresholds, reviewer identity and role, precise human-review powers, ownership disputes and appeal process, recovery freeze/temporary controls, compromised-session handling, audit fields/retention, notification channels, anti-impersonation tests, dedicated-deployment handling, SLA, MVP status.

## D-ORG-024 — Boundaries of platform support during assisted recovery
- **Status:** CONFIRMED — founder approved explicitly on 2026-11-07.
- **Decision:** LAFTA platform support may review evidence pertinent to an administrative-access recovery case and initiate a **specific, authorized, narrowly bounded recovery action**. This authority does **not** confer the organization's ordinary administrator identity or permissions, allow impersonating its administrator, or permit accessing unrelated organizational operational data.
- **Approval evidence (founder):** «أوافق على D-ORG-024: فريق دعم LAFTA يراجع أدلة الاستعادة ويمكنه بدء إجراء استعادة محدد ومصرّح به، بدون انتحال دور مدير الشركة أو الوصول لبياناتها التشغيلية غير المرتبطة بطلب الاستعادة. وثّق القرار ونكمل.»
- **Product rationale (analysis, not founder quotation):** Restore access in exceptional cases while limiting cross-tenant exposure, organizational data access, and the damage from compromised or mistaken support action.
- **Consequences:** Recovery-case access and organization business-administration access are conceptually separate. A support user may see only case-relevant recovery evidence under a bounded authorization, rather than a company's general dashboard, bookings, customer lists, finance, or orders. Merely opening or initiating a recovery request must not by itself grant administrative control. Existing D-ORG-017, D-ORG-021, D-ORG-022 and D-ORG-023 still apply.
- **Explicitly not decided:** Identity/evidence requirements, which specific support actions are allowed, who approves recovery, whether separate authorization is needed for risky cases, emergency containment, evidence visibility/retention, audit event details, notices, appeals, dedicated deployments, MVP.

## D-ORG-025 — Independent additional approval for high-risk recovery
- **Status:** CONFIRMED — explicitly approved by founder on 2026-11-07.
- **Decision:** Organization-administration recovery cases that are **high-risk or disputed** require an **additional independent authorization** before administrative control is restored. This extra approval is **not mandated for every routine recovery**. Independent means distinct from the person who reviewed the case; the eligible approver, independence criteria, and practical solo-founder escalation process remain OPEN.
- **Approval evidence (founder):** «أوافق على D-ORG-025: الحالات عالية الخطورة أو المتنازع عليها تحتاج اعتمادًا مستقلًا إضافيًا قبل استعادة التحكم الإداري، دون فرض الاعتماد المزدوج على كل حالات الاستعادة. وثّق القرار ونكمل تحليل مسار التصعيد لفريق LAFTA الفردي.»
- **Product rationale (analysis, not a founder quotation):** Reduce the risk of a single mistaken or compromised case reviewer transferring control of a business, without slowing routine, adequately verified recovery with a blanket dual-approval requirement.
- **Consequences:** Case review and high-risk authorization are separate functions; support authority remains bounded under D-ORG-024. When no independent approver is available, a high-risk/disputed case cannot be treated as approved through the same person's second click or a silent override. The actual escalation/holding policy is OPEN for D-ORG-026. Preserve an auditable decision record as a PROPOSED operational detail, not yet a finalized audit specification.
- **Explicitly not decided:** Risk categorization and disputed-case tests; who qualifies as an independent authorizer; whether an external trusted reviewer is acceptable; solo-operator fallback; hold duration and communications; emergency containment; evidence thresholds; appeals; dedicated enterprise responsibilities; MVP commitment.


## Current discovery checkpoint — D-ORG-024 approved (2026-11-07)
- **CONFIRMED:** Support may examine recovery-case-relevant evidence and initiate a specifically authorized recovery procedure, without impersonating organization admins or browsing unrelated business data.
- **Founder approval:** «أوافق على D-ORG-024: فريق دعم LAFTA يراجع أدلة الاستعادة ويمكنه بدء إجراء استعادة محدد ومصرّح به، بدون انتحال دور مدير الشركة أو الوصول لبياناتها التشغيلية غير المرتبطة بطلب الاستعادة. وثّق القرار ونكمل.»
- **Dependencies:** D-ORG-017 (deny precedence), D-ORG-021 (bounded admin authorization), D-ORG-022 (last admin), D-ORG-023 (tiered recovery).
- **OPEN NEXT — D-ORG-025:** Whether high-risk assisted recovery requires independent authorization separate from the case reviewer.
- **Historical note:** Earlier OPEN references to D-ORG-024 are dated checkpoints superseded by this current one.
- **DEFERRED:** Implementation, architecture stack, database and Claude prompts.


## Current discovery checkpoint — D-ORG-025 approved (2026-11-07)
- **CONFIRMED:** Independent additional authorization is required before restoring organization administrative control in high-risk or disputed cases; routine cases do not automatically require dual approval.
- **Founder approval:** «أوافق على D-ORG-025: الحالات عالية الخطورة أو المتنازع عليها تحتاج اعتمادًا مستقلًا إضافيًا قبل استعادة التحكم الإداري، دون فرض الاعتماد المزدوج على كل حالات الاستعادة. وثّق القرار ونكمل تحليل مسار التصعيد لفريق LAFTA الفردي.»
- **Prior constraints retained:** D-ORG-022 last administrator protection; D-ORG-023 tiered recovery; D-ORG-024 no support impersonation or unrelated tenant-business access; D-ORG-021 restricted delegation.
- **OPEN NEXT — D-ORG-026:** What should LAFTA do when a high-risk/disputed recovery case requires an independent approver but the platform is operated by one person and no approver is available?
- **Not approved yet:** Any specific external approver, time delay, self-override, vendor/technology, SLA, or release policy.
- **Historical note:** The earlier D-ORG-024 checkpoint and older D-ORG-025 OPEN text are preserved as historical states; this latest checkpoint is authoritative.
- **DEFERRED:** Implementation code, database/schema, technical stack, Claude handoff and MVP scope.


## D-ORG-026 — Escalation when independent authorizer is unavailable (solo LAFTA operator)
- **Status:** CONFIRMED — founder explicitly approved on 2026-11-07.
- **Decision:** LAFTA may escalate a high-risk or disputed organization-admin recovery case to a **qualified, independently acting, specifically authorized approver**. If no such independent approval is available, **restoration of organization administrative control stays on hold**.
- **Founder approval evidence (verbatim):** «أوافق على D-ORG-026: نسمح بالتصعيد لمُعتمد مستقل مؤهل ومصرّح له عند الحاجة في الحالات عالية الخطورة أو المتنازع عليها، مع تعليق استعادة التحكم الإداري إذا لم يتوفر اعتماد مستقل. وثّق القرار ونكمل.»
- **Rationale (analysis, not founder quote):** Enforce D-ORG-025 without requiring the solo founder to masquerade as two independent authorizers; reduce risk of wrongful control transfers.
- **Consequences:** Neither self-approval nor silent overrides can satisfy the independent-authorization requirement. A held recovery is **not** an approval, a rejection of ownership, or an automatic deactivation of the organization. Existing D-ORG-024 limits on support access to unrelated tenant data remain in force.
- **Not decided:** Specific approver or external partnership, evidence sharing and privacy permissions, independence/conflicts tests, legal responsibilities and contracts, response times, hold notifications/appeals, emergency containment, monetary costs, enterprise-deployment specifics, MVP scope.
- **Dependencies:** D-ORG-022 (protect last effective admin), D-ORG-023 (tiered recovery), D-ORG-024 (restricted support access), D-ORG-025 (independent high-risk approval).

## Latest discovery checkpoint — D-ORG-026 approved (2026-11-07)
- **CONFIRMED:** 26 decisions (D-ORG-001 through D-ORG-026). Escalation to an authorized independent approver is permitted for high-risk/disputed recovery; administrative-control restoration remains pending if independent approval is unavailable.
- **OPEN NEXT — D-ORG-027:** Minimum necessary recovery evidence and confidentiality/conflict-of-interest boundaries for independent approvers.
- **PROPOSED, not approved:** Share a case-limited, redacted evidence package with an independent approver screened for conflicts; preserve the hold when safeguards fail.
- **Historical note:** Earlier mentions of D-ORG-026 as OPEN are past checkpoints, superseded by this latest status.
- **DEFERRED:** Implementation, code, technical stack, Claude prompts and any final MVP inclusion.


## D-ORG-027 — Case-limited independent-approver evidence access
- **Status:** CONFIRMED — founder approved 2026-11-07.
- **Decision:** The independent approver may access **only the evidence necessary for each individual recovery case**, with unrelated information protected. The approver's independence and absence of conflicts of interest must be checked before access. The approver is **not** granted access to organization operational data.
- **Founder approval (verbatim):** «أوافق على D-ORG-027: المُعتمد المستقل يطّلع فقط على الأدلة الضرورية لكل حالة استعادة، مع حماية البيانات غير اللازمة والتحقق من استقلاله وعدم وجود تضارب مصالح، دون منحه وصولًا لبيانات التشغيل. وثّق القرار ونكمل.»
- **Rationale (analysis, not a founder quotation):** Enable genuinely independent recovery authorization while limiting exposure of identity, business and customer data and protecting neutrality of the decision.
- **Business behavior:** Evidence visibility is case-scoped; no general cross-tenant browsing, no organization-dashboard impersonation, no booking/customer/financial operational access. If independence cannot be established, this approver cannot decide the case; D-ORG-026's recovery hold still applies when valid independent authorization is unavailable.
- **Dependencies:** D-ORG-023 tiered recovery, D-ORG-024 support access restriction, D-ORG-025 independent high-risk authorization, D-ORG-026 qualified approver and hold policy.
- **Not yet decided:** Which evidence is essential by case type; masking/redaction mechanics; who verifies impartiality; what happens if a conflict is discovered midway; replacement-approver procedure; retention, audit detail, legal obligations, channels of evidence exchange or MVP priority.

## Latest discovery checkpoint — D-ORG-027 approved (2026-11-07)
- **CONFIRMED:** 27 structural decisions, D-ORG-001 through D-ORG-027.
- **OPEN NEXT — D-ORG-028:** If a conflict of interest or loss of independence is identified before or during an external approver's review, should the approver be removed and the case reassigned, and what is the status of work already performed?
- **PROPOSED (not approved):** Immediately suspend that approver's decision authority and evidence access; preserve an audit trail and reassign to a different verified independent approver, or keep administrative restoration on hold when none is available. Avoid treating a contaminated approval as valid by default.
- **DEFERRED:** Implementation stack, code, database, execution prompts, MVP commitment.
- **Historical-status note:** Earlier references marking D-ORG-027 OPEN describe prior checkpoints; this latest section is authoritative.


## D-ORG-028 — Conflict of interest discovered in independent recovery approval
- **Status:** CONFIRMED — founder approved on 2026-11-07.
- **Decision:** On verified conflict of interest involving an independent approver, remove the approver from the case, terminate their case-evidence access, and restart independent review with a different qualified independent approver. Prior approval from the conflicted approver cannot serve as a valid basis for administrative-control restoration. If no replacement is available, restoration remains on hold.
- **Founder approval (verbatim):** «أوافق على D-ORG-028: عند التحقق من تضارب مصالح المُعتمد المستقل، يتم استبعاده من الحالة وإيقاف وصوله للأدلة وإعادة المراجعة بواسطة مُعتمد مستقل مؤهل، ولا تُقبل موافقته السابقة كأساس صالح لاستعادة التحكم. إذا لم يتوفر بديل تظل الاستعادة معلقة. وثّق القرار ونكمل.»
- **Rationale (analysis, not quoted founder rationale):** Preserve the actual independence required by D-ORG-025..027, prevent further exposure of recovery evidence, and avoid using compromised authorization as the basis for restoring administrative control.
- **Consequences:** Case must distinguish verified conflict from mere allegation; reviewer removal and evidence-access withdrawal need to be recorded; a new qualified approver must independently reassess the case. A hold is on restoring administrative control, not necessarily on every other case-support activity.
- **Boundaries:** Does not automatically revoke administrative control if restoration already happened before a conflict was discovered. That post-restoration scenario is the next open decision. No automatic deletion of historic audit records or evidence is approved; no data-retention mechanics, notification recipients, case response times, or technical revocation method are settled.
- **Dependencies:** D-ORG-023 tiered recovery, D-ORG-024 restricted platform support, D-ORG-025 independent high-risk approval, D-ORG-026 hold without independent approval, D-ORG-027 case-limited evidence and conflict screening.

## Latest discovery checkpoint — D-ORG-028 approved (2026-11-07)
- **CONFIRMED:** 28 structural decisions, D-ORG-001 through D-ORG-028.
- **OPEN NEXT — D-ORG-029:** What should LAFTA do if a conflicted approver is discovered **after** administrative-control restoration has already occurred? Consider immediate containment vs automatic revocation, preserving customer/business continuity, and independent reassessment.
- **PROPOSED, not approved:** Immediately open a security review and apply narrowly scoped temporary protections to high-risk administrative actions while a new independent reassessment determines appropriate disposition; do not automatically cancel operational commitments or presume the rightful owner.
- **Other OPEN:** Evidence access and retained copies after revocation, conflict verification criteria, notifications, evidence/audit retention, appeals, timeline and MVP priority.
- **Historical note:** Earlier D-ORG-028 OPEN references are superseded by this checkpoint.
- **DEFERRED:** Implementation code, stack/schema, Claude prompts and MVP commitment.


## D-ORG-029 — Verified conflict discovered after completed administrative recovery
- **Status:** CONFIRMED — founder explicitly approved on 2026-11-07.
- **Decision:** If a conflict of interest involving the independent approver is discovered after administrative control has already been restored, open an **independent security review** and apply **temporary, narrowly scoped containment** to high-risk administrative actions. Do **not** automatically reverse the completed restoration or suspend the organization's business operations in their entirety.
- **Founder approval (verbatim):** «أوافق على D-ORG-029: عند اكتشاف تضارب مصالح المُعتمد بعد تنفيذ الاستعادة، نفتح مراجعة أمنية مستقلة ونطبق احتواءً مؤقتًا ومحدودًا للإجراءات الإدارية عالية الخطورة، دون إلغاء الاستعادة أو تعطيل تشغيل الشركة بالكامل تلقائيًا. وثّق القرار ونكمل.»
- **Rationale (analysis, not founder quotation):** Reduce risk of further unauthorized privilege/ownership changes while avoiding prejudgment of the rightful administrator and preserving unaffected customer/business activity.
- **Consequences:** Separate post-recovery security containment from recovery approval validity and final ownership adjudication; preserve existing operational records and commitments; ensure independent review of the prior compromised approval. No automatic cancellation of bookings/orders or assumed ownership reversal.
- **Dependencies:** D-ORG-021 restricted permission management; D-ORG-022 protect final effective administrator; D-ORG-024 support authority limits; D-ORG-025 independent approval; D-ORG-026 independent escalation; D-ORG-027 case-limited evidence; D-ORG-028 conflicted approver handling.
- **Not decided:** Who may initiate/authorize or lift containment; which administrative actions are sensitive; containment duration, emergency exceptions, dispute notices, investigation outcomes, appeal, data handling, detailed audit/SLA, MVP priority.

## Latest discovery checkpoint — D-ORG-029 approved (2026-11-07)
- **CONFIRMED:** 29 structural decisions, D-ORG-001..D-ORG-029.
- **OPEN NEXT — D-ORG-030:** Who may authorize, apply and lift temporary high-risk administrative containment while an independent post-restoration review is underway?
- **PROPOSED (not approved):** Assign containment authority separately from organization admin and recovery reviewer; apply only case-scoped, time-bounded restrictions with recorded rationale and independent oversight for high-risk actions. Specific approver, expiry and scope rules remain OPEN.
- **DEFERRED:** Implementation details, stack/schema, Claude prompts, MVP feature commitment.
- **Historical status note:** Earlier OPEN markers below are snapshots, not current decisions.


## D-ORG-030 — Approved security containment authority
- **Status:** CONFIRMED — founder explicitly approved on 2026-11-07.
- **Decision:** A specifically authorized LAFTA security officer may impose *temporary, narrowly scoped containment* of high-risk administrative actions when a risk is documented. The decision must be recorded; whether to continue restrictions or lift them is subject to independent review.
- **Founder approval (verbatim):** «أوافق على D-ORG-030: مسؤول أمني مخوّل في LAFTA يقدر يفرض احتواءً مؤقتًا ومحدودًا عند خطر موثّق، مع تسجيل القرار وإخضاع استمرار القيود أو رفعها لمراجعة مستقلة. وثّق القرار ونكمل.»
- **Rationale (product analysis, not quoted founder rationale):** Enable timely action to prevent further harmful changes without giving the solo platform operator unchecked long-term control over a customer's organization. Preserve separation between immediate security response and independent review.
- **Consequences:** Containment authority is platform security-specific, not automatic organization-administrator impersonation or access to operational customer data. Record risk basis, actor, affected organization, action scope and review requirement conceptually. Unaffected business operations continue under D-ORG-029. Reviewers must satisfy independence principles already approved for high-risk recovery where relevant; precise assignment is OPEN.
- **Not decided:** Which actions count as high-risk; how temporary duration/expiry and extensions work; what to do if the independent reviewer is unavailable; notice and appeal procedures; audit content/retention; emergency overrides; MVP scope; technical enforcement. No unilateral indefinite containment was approved.
- **Dependencies:** D-ORG-021 (delegated permission administration), D-ORG-024 (platform support access limits), D-ORG-025..028 (independence/conflicts), D-ORG-029 (temporary narrow containment after completed restoration).

## Latest discovery checkpoint — D-ORG-030 approved (2026-11-07)
- **CONFIRMED:** D-ORG-001 through D-ORG-030. D-ORG-030 authorizes documented, temporary, narrow security containment by an authorized LAFTA security officer, subjecting continued restrictions or lifting them to independent review.
- **OPEN NEXT — D-ORG-031:** What duration and reassessment policy prevents time-limited security containment becoming indefinite if the independent review takes longer than expected?
- **PROPOSED, not approved:** Explicit initial review deadline and independently authorized renewal, with escalation when the deadline is missed; final behavior at deadline is still OPEN.
- **DEFERRED:** Technical implementations, code, schemas, stack, Claude prompts, final MVP placement.
- **Historical note:** Earlier mentions of D-ORG-030 as OPEN are historical snapshots, not current status.


## D-ORG-031 — Time-bounded containment review and independently approved renewal
- **Status:** CONFIRMED — founder explicitly approved on 2026-11-07.
- **Decision:** Every temporary security containment measure must have a clear review deadline set at the outset. Continuing the restriction requires independent review and explicit authorization to renew. If review is delayed or unavailable, escalate instead of silently extending the restriction. **What happens to the live restriction after the deadline passes without a review decision is OPEN.**
- **Founder approval (verbatim):** «أوافق على D-ORG-031: الاحتواء الأمني المؤقت لازم يكون له موعد مراجعة واضح، واستمراره يحتاج مراجعة مستقلة وتصريحًا بالتجديد، مع تصعيد التأخير بدل التجديد الصامت. تفاصيل انتهاء المدة دون مراجعة تظل مفتوحة. وثّق القرار ونكمل.»
- **Rationale (product analysis, not founder quotation):** Prevent nominally temporary controls from becoming unaccountable indefinite restrictions, while preserving a safe escalation path for complex recovery-related incidents.
- **Business implications:** Affected organization should not be subjected to untracked renewals; the case must conceptually distinguish the containment start, scheduled review, review outcome and escalation status. Review deadline is **not necessarily** automatic expiry.
- **Dependencies:** D-ORG-029 temporary narrowly scoped containment, D-ORG-030 authorized security officer and independent oversight; D-ORG-025..028 independent reviewer qualification and conflicts.
- **Not decided:** Specific review deadline (hours/days), what occurs to active restrictions at the deadline if no independent decision, escalation recipients/method, notification to organization, emergency exceptions, renewal cap, audit retention, MVP commitment or any implementation mechanism.

## Latest discovery checkpoint — D-ORG-031 approved (2026-11-07)
- **CONFIRMED:** D-ORG-001 through D-ORG-031.
- **OPEN NEXT — D-ORG-032:** When a containment review deadline passes without independent review or renewal authorization, what safeguards and restriction state should apply?
- **PROPOSED (not approved):** Treat deadline breach as a distinct escalated overdue state; avoid both silent indefinite continuation and unsafe unconditional release. Compare time-limited safeguards, escalation and proportionality before approval.
- **DEFERRED:** Code, implementation, database, technology stack, Claude prompts and final MVP scope.
- **Historical note:** Prior D-ORG-031 OPEN markers are historical snapshots, superseded by this checkpoint.


## D-ORG-032 — Overdue containment review: preliminary direction (2026-11-07)
- **Status: OPEN QUESTION — PRELIMINARY DIRECTION ONLY, NOT CONFIRMED.**
- **Founder statement (verbatim):** «أوافق مبدئيًا على اتجاه A في D-ORG-032: حالة تصعيد متأخر مع حماية استثنائية محدودة، بشرط ألا تتحول إلى تجديد صامت. حلّل ضوابطها قبل الاعتماد النهائي.»
- **Preliminary direction, not a decision:** Distinguish an overdue review from an independent approval to renew restrictions. Consider a separate, proportionate, exceptional safeguard that cannot silently reproduce the prior containment indefinitely.
- **Proposed guardrails for explicit founder decision:** (1) Flag overdue and escalate immediately; (2) preserve a written risk basis, scope and accountable owner; (3) distinguish any exceptional safeguard from a renewal and prevent an unrestricted unilateral rollover; (4) use a strict time cap and explicit evidence of independent authorization for any renewal of the original containment; (5) leave unaffected business operations active and preserve appeal/audit visibility; (6) if the independent reviewer is absent at the hard stop, do not infer consent, renewal, or automatic full release without a separately approved fallback policy.
- **Critical unresolved contradiction:** A restriction continuing past the review deadline without independent authorization may amount to a prohibited silent extension under D-ORG-031, even if renamed an exceptional safeguard. Legal/operational conditions for an alternative protection and an absolute cap remain UNAPPROVED.
- **Current OPEN NEXT — D-ORG-032:** Determine whether a separately bounded emergency safeguard can be valid at a missed review deadline and who, if anyone, may authorize it. Exact duration, hard-stop behavior, external independent escalation, notifications and appeals are OPEN.
- **Dependencies:** D-ORG-029..031 (narrow containment, initial security authority, independent continuation), D-ORG-025..028 (independent qualification and conflict protection).
- **DEFERRED:** Technology, data schema, coding, execution prompts, binding MVP commitments.
- **Authoritative status:** 31 decisions confirmed, D-ORG-032 NOT confirmed. Older discussion of options A/B/C is illustrative, not an approval.


## D-ORG-032 — Further analysis checkpoint: overdue restrictions / no new emergency grant (2026-11-07)
- **Status:** OPEN QUESTION — NOT CONFIRMED. **Confirmed count remains 31** (D-ORG-001..D-ORG-031).
- **Founder statement (verbatim):** «في D-ORG-032 أفضّل عدم السماح بحماية استثنائية جديدة بدون اعتماد مستقل. خلينا نحلل مصير القيود القائمة عند تجاوز الموعد قبل اعتماد القرار.»
- **Preference only / not an approved decision:** Do not establish any *new* exceptional safeguard without independent authorization. Existing restrictions at a missed review deadline still require explicit disposition; this statement does not approve automatic release, rollover, or extension.
- **Already CONFIRMED by D-ORG-031:** Every containment has an explicit review deadline; continuation/renewal needs independent review and explicit renewal authorization; delays escalate, never silently renew. The review deadline is not necessarily the same as the expiration of the original authorization.
- **Key distinction (OPEN design):** `review deadline` (when reassessment is due) vs `original authorized validity end` (when the current authorization ceases) vs `new renewal authorization` (separate independent approval). An overdue review must not create new authority.
- **Candidate 1 — Preauthorized fixed expiry (PROPOSED):** At an overdue review, escalate and notify; any restriction remains only through the original *explicitly authorized* hard expiry, if and only if that original approval already provided it. At that expiry restrictions cease absent independent renewed authority. No new protective control is introduced. This requires approving whether a review deadline can precede an approved expiry; avoid implicit continuance.
- **Candidate 2 — Deadline equals expiry (PROPOSED):** Original containment ends exactly at review deadline unless renewed independently. Clear accountability but may re-enable irreversible high-risk changes while disputes remain unresolved.
- **Candidate 3 — Hold existing restrictions until independent review (ANALYZED, disfavored / not approved):** Avoids some immediate risks but amounts to unbounded renewal if expiry is not independently authorized; conflicts with the spirit of D-ORG-031. Must not be assumed.
- **Non-negotiable invariant from confirmed decisions:** No automatic cancellation of business operations/commitments; no administrative recovery rollback just because the reviewer was conflicted (D-ORG-029); record and escalate overdue status; no independent approval inferred from reviewer unavailability.
- **Edge cases to decide later:** reviewer unavailable on weekend; imminent irreversible ownership transfer at hard expiry; multiple scopes/actions with different expiry; appeal/notification; partial approval; expiry due while a system outage prevents confirmation; legal order/active fraud (separate authority, not assumed).
- **Next single decision question:** Should the originally authorized restriction have an explicit hard expiry separate from (and possibly later than) the review deadline, with mandatory release at that hard expiry absent independently approved renewal, OR should the review deadline itself always be the hard expiry? No new exceptional safeguard without independent approval is the founder's expressed preference, NOT yet an approved rule.
- **Sources consulted for analysis only:** NIST SP 800-61 Rev. 3 (2025), https://csrc.nist.gov/pubs/sp/800/61/r3/final; ACSC Practitioner Guidance, https://www.cyber.gov.au/publication/cyber-security-incident-response-planning-practitioner-guidance. Neither mandates a specific LAFTA expiry policy.
- **DEFERRED:** exact durations, legal hold scenarios, enforcement mechanisms, technology/schema/code, execution prompts, MVP commitment.
- **Latest authoritative checkpoint:** D-ORG-032 still OPEN; historical A preliminary preference is narrowed by this new founder preference. Earlier sections remain historical discovery notes.


## D-ORG-032 — Risk assessment checkpoint: distinct review deadline and original hard expiry (2026-11-07)
- **Status:** OPEN QUESTION; founder preference only. **Confirmed decisions remain D-ORG-001..031 (31).**
- **Most recent founder wording (verbatim):** «في D-ORG-032 أميل إلى فصل موعد المراجعة عن الحد النهائي للتصريح الأصلي، مع منع أي استمرار بعد الحد النهائي دون اعتماد مستقل. خلينا نفحص مخاطر النموذج قبل الاعتماد النهائي.»
- **Current preference (not approved):** Permit `review_deadline` earlier than the initial authorization's explicitly defined `hard_expiry`; never continue the affected restriction beyond hard expiry without fresh independent approval. No new exceptional safeguard without independent approval remains the previously expressed preference.
- **Approved baseline:** D-ORG-029 narrowly scoped containment and uninterrupted unrelated operations; D-ORG-030 recorded authorized security intervention with independent review of continuation/lifting; D-ORG-031 mandatory review deadline, explicit independent renewal and escalation of overdue review.
- **Key design nuance:** A missed *review deadline* marks a process breach and triggers escalation; it need not immediately cancel an *already valid original authorization*. Reaching `hard_expiry` ends that original authorization. Neither event itself decides ownership or grants new permissions.
- **Risk assessment (qualitative, proposed):** (1) high: sensitive ownership/privilege actions become available when temporary restriction expires while ownership dispute is live; (2) high: silent or mislabeled rollover after hard expiry; (3) high operational: independent reviewer unavailable near expiry; (4) medium/high: collateral impact to unaffected bookings/orders; (5) high: dispute/appeal or irreversible action during a gap. Severity labels are illustrative rather than assessed probabilities.
- **Proposed controls, not approved:** preset written review and hard-expiry timestamps; early escalation with named owner; independent renewal decision before hard expiry; restrict only specified high-risk actions; preserve unrelated business operations; evidence/notice/appeal records; show outstanding disputes even when temporary restriction lapses. No legal hold, alternative emergency authority, or silent renewal may be inferred.
- **Five acceptance scenarios to decide:** (a) reviewer misses deadline but original authorization still valid; (b) hard expiry with no reviewer and high-risk transfer pending; (c) review completed but not renewal-approved; (d) conflicted reviewer (D-ORG-028) and no replacement; (e) simultaneous restrictions with different scopes/expiries.
- **Unresolved:** Whether expiry causes automatic technical lifting or cessation of the temporary rule with separately authorized independent blocks remaining; handling irreversible transfer after expiry; exact durations, independence coverage schedule, audit and notification specifics, legal constraints, product/MVP placement. **No authorization invented for any post-expiry protection.**
- **Next single question:** On reaching hard expiry without fresh independent renewal, should the temporary restriction cease automatically as an authorization rule (without granting new privileges), with any other separately authorized protections evaluated on their own merits? Clarify the difference between expiry of one restriction and a guaranteed ability to execute sensitive action.
- **External comparators (not binding requirements):** NIST SP 800-61r3 (2025) on response trade-offs/escalation, https://csrc.nist.gov/pubs/sp/800/61/r3/final ; ACSC practitioner guidance (reviewed Dec 2024) on impact, effectiveness and duration of containment, https://www.cyber.gov.au/publication/cyber-security-incident-response-planning-practitioner-guidance ; NIST SP 800-53r5 AC-2(2) on predefined lifetime for temporary/emergency *accounts* (analogy only, not a LAFTA containment-specific mandate), https://doi.org/10.6028/NIST.SP.800-53r5 .
- **DEFERRED:** implementation/schema, code, Claude handoff, stack, final MVP.


## D-ORG-032 — Final wording review checkpoint (2026-11-07)
- **Status:** OPEN QUESTION — founder asks to review final wording **before approval**. CONFIRMED decisions remain D-ORG-001..031 (31).
- **Latest founder wording (verbatim):** «أميل للموافقة في D-ORG-032 على انتهاء القيد المؤقت عند الحد النهائي للتصريح الأصلي دون تجديد مستقل، مع استمرار أي قيود أخرى سارية وعدم منح صلاحيات جديدة تلقائيًا. خلينا نراجع الصياغة النهائية قبل الاعتماد.»
- **PROPOSED decision text, NOT APPROVED:** Each security containment authorization must specify at issuance a mandatory independent-review deadline and a separate hard expiry no later than its expressly authorized maximum lifetime; review may occur earlier than expiry. If review is overdue, immediately escalate and document it, but do not create new safeguards, renew, enlarge or silently extend restrictions without independent authorization. Existing restrictions may remain in force only for the remaining term of the original authorization, within its original action and scope limits. At hard expiry, the specific temporary containment restriction ceases absent fresh independent review and explicit renewal authorization. Any *other*, independently valid and authorized restrictions continue under their own rules. Expiry does not grant any permissions, decide ownership or reverse a recovery. The affected action must still be evaluated against existing grants, explicit denies, and other valid restrictions. Unaffected operations continue.
- **Tension surfaced:** If an existing authorization was the only barrier to an irreversible sensitive action, expiry could make that action available under a user's already-valid permissions even while a dispute remains open. The process may escalate, notify and preserve evidence, but cannot quietly invent a new hold. A separately valid legal/court restriction may apply only if independently established, not assumed by this decision.
- **Clarification to D-ORG-030:** Expiry by the originally preset authorization boundary is not an *ad hoc discretionary lifting* by a platform officer; discretionary early release/continuation remains under independent review as previously decided.
- **Acceptance scenarios for final decision:** 1) Review deadline missed but original authorization remains valid: overdue, escalate, no new restriction; 2) independent approval before expiry: new expressly authorized period; 3) expiry without approval: specific restriction ends, others evaluated independently; 4) sensitive transfer pending at expiry: no assumed emergency extension; 5) original-grant user vs no-grant user: expiry cannot create missing ALLOW; 6) multiple restrictions have separate expiries.
- **Still OPEN / not implied:** numerical durations, review-to-expiry interval, who receives notice and appeals, exact risk-action catalog, disputed transfer/legal hold behavior, system-outage handling, independence scheduling, incident evidence retention, MVP and implementation.
- **Source comparison only:** NIST SP 800-61r3 (2025) and ACSC Practitioner Guidance (reviewed 2024) support proportional, documented, time-aware incident handling but do not prescribe this policy.
- **Next checkpoint:** founder's explicit final approval or revision of the proposed text above. Do not count D-ORG-032 as CONFIRMED until then.


## D-ORG-032 — Expiry of temporary security containment
- **Status:** CONFIRMED — final founder approval on 2026-11-07. **This section supersedes all older D-ORG-032 OPEN / preliminary snapshots above.**
- **Founder approval (verbatim):** «أوافق نهائيًا على D-ORG-032 بالصياغة المقترحة: موعد مراجعة وحد نهائي منفصلان ومحددان من البداية، والتصعيد عند تأخر المراجعة، وعدم استمرار القيد بعد الحد النهائي إلا بتجديد مستقل صريح، مع استمرار القيود الأخرى السارية وعدم منح صلاحيات جديدة تلقائيًا. وأنا مدرك لخطر عودة إمكانية تنفيذ إجراءات حساسة كانت ممنوعة فقط بهذا القيد. وثّق القرار كـCONFIRMED ونكمل.»
- **Approved decision:** At initial authorization, define both an explicit review deadline and an original hard expiry; the review deadline may precede hard expiry. Missing review triggers recorded escalation, not silent renewal or fresh authority. The original, narrowly scoped restriction can remain active only within its preauthorized scope and term. Once hard expiry is reached, the *specific* temporary restriction ceases unless an independent reviewer expressly authorized renewal. Any other independently valid restrictions continue under their own authorizations. Expiry does not grant new permissions, decide company ownership, or silently undo any separate control. Unrelated operations continue.
- **Explicitly acknowledged residual risk:** If the expired containment was the only barrier to an already-valid permission for a sensitive action, that action may become available before an underlying ownership dispute is resolved. No unapproved replacement protection or unilateral extension is inferred.
- **Rationale (analysis, not founder quotation):** Prevent indefinite unilateral administrative restrictions while leaving time for independent review and honoring the originally authorized containment period.
- **Dependencies:** D-ORG-017 explicit deny/default deny; D-ORG-018 explicit scope; D-ORG-029 narrow containment; D-ORG-030 platform security authority; D-ORG-031 independent renewal and overdue escalation; D-ORG-025..028 independence controls.
- **Not decided:** Numerical time limits, sensitive action catalog, reviewer scheduling, notification, appeal, legal restraints, outage behavior, audit retention and MVP scope.

## D-ORG-033 — Which administrative actions may be contained?
- **Status:** OPEN QUESTION — NOT APPROVED.
- **Question:** Should containment be limited to an explicitly identified list of high-risk administrative actions per incident, rather than a blanket administrative or product-wide suspension?
- **Option A — PROPOSED:** Explicit, case-specific list of affected high-risk actions; preserve access/operations that are unrelated. A written reason and scope for each affected action; categories and exceptions still OPEN.
- **Option B — PROPOSED:** Entire administrative area can be suspended as a unit during a documented incident. Simpler but potentially excessive.
- **Option C — PROPOSED:** Fixed universal list of actions suspended in all incidents. Predictable but often mismatched to incident scope.
- **Next checkpoint:** Founder decision on D-ORG-033 only; do not infer approval from recommendation.

## Latest authoritative checkpoint — 2026-11-07
- **CONFIRMED:** D-ORG-001 through D-ORG-032 (32 decisions).
- **OPEN:** D-ORG-033 (scope of high-risk administrative actions subject to containment).
- **Historical status warning:** Earlier declarations in this file treating D-ORG-032 as OPEN are historical and superseded, not current.
- **DEFERRED:** implementation, database, code, stack, Claude prompts, final MVP.


## D-ORG-033 — Incident-scoped containment of administrative actions (FINAL APPROVAL — 2026-11-07)
- **Status:** CONFIRMED. Supersedes earlier D-ORG-033 OPEN statements.
- **Founder approval (verbatim):** «أوافق على D-ORG-033: الاحتواء الأمني يستهدف إجراءات إدارية عالية الخطورة يتم تحديدها صراحة لكل حادث حسب الخطر الموثّق، مع استمرار الإجراءات والعمليات غير المتأثرة، ودون إيقاف الإدارة بالكامل تلقائيًا. وثّق القرار ونكمل.»
- **Approved rule:** Temporary security containment specifies high-risk administrative actions for each incident, individually justified against the documented threat. All unrelated administrative and operational actions continue; do not automatically suspend the entire company administration.
- **Rationale (analyst inference, not founder quotation):** Proportionate incident response limits operational collateral damage, while preserving explicit incident-specific risk controls.
- **Interactions:** D-ORG-029 narrow containment / independent investigation; D-ORG-030 recorded security authority and independent review; D-ORG-031 review deadline; D-ORG-032 initial authorization hard expiry and no silent extensions; D-ORG-017/018 permissions remain separate from temporary restrictions.
- **Acceptance examples:** (a) Contested ownership change: ownership-transfer action can be nominated for temporary containment with documented reason; (b) existing unrelated booking management remains available subject to ordinary permissions; (c) another incident can have a different action set; (d) no default all-admin shutdown; (e) a request to enlarge action coverage must not silently bypass the prior authorization's scope, review, and expiry requirements.
- **Not decided:** Canonical action classification, who defines and revises the list, evidence standards, expanding/reducing scope during live containment, extreme full-admin compromise cases, notice/appeal/audit detail, numerical durations and MVP. Example action names are not approved policy entries.
- **Source comparison only:** NIST SP 800-61 Rev. 3 and ACSC Practitioner Guidance discuss limiting incident impact, considering containment scope, timing and business disruption. They do NOT themselves adopt LAFTA-specific action categories.

## D-ORG-034 — Defining and changing incident-specific containment scope
- **Status:** OPEN QUESTION / PROPOSED OPTIONS ONLY — no approval.
- **Question:** Who can designate the specific high-risk actions covered by containment, and what governance applies when the action list must expand or shrink during an incident?
- **A (recommended PROPOSED):** Security authority may select documented actions within an explicitly bounded authorization; any later widening of scope requires new explicit authorization and applicable independent review, not a quiet edit. Narrowing can be proposed and independently reviewed under D-ORG-030; preserve evidence/version history. Exact approvals OPEN.
- **B (PROPOSED):** The security officer may adjust the list during the approved term within delegated limits, with record and subsequent review; risk of unapproved expansion.
- **C (PROPOSED):** A fixed list is signed off once per incident and cannot be modified; change needs entirely new incident/containment authorization, even to narrow.
- **Next:** Discuss D-ORG-034 only. Do not convert any option into CONFIRMED without founder approval.

## Latest authoritative checkpoint — 2026-11-07 (replaces prior status summaries)
- **CONFIRMED:** D-ORG-001 through D-ORG-033 (33 decisions).
- **OPEN:** D-ORG-034.
- **Historical warning:** Older OPEN labels for D-ORG-032 and D-ORG-033 within this cumulative log are superseded by their final approval sections.
- **DEFERRED:** Implementation, code, database/stack, Claude handoff and MVP scope.


## D-ORG-034 — Explicit authorization for widening incident containment (FINAL APPROVAL — 2026-11-07)
- **Status:** CONFIRMED. Supersedes earlier D-ORG-034 OPEN/PROPOSED statements.
- **Founder approval (verbatim):** «أوافق على D-ORG-034: نطاق الاحتواء يحدد بإجراءات إدارية صريحة ومبررة، وأي توسيع أثناء الحادث يحتاج تصريحًا جديدًا صريحًا ومراجعة مستقلة مناسبة، ولا يحدث تعديل صامت. تفاصيل تقليص النطاق تظل مفتوحة. وثّق القرار ونكمل.»
- **Approved rule:** For each incident, the set of restricted high-risk administrative actions must be explicit and justified against the documented risk. Adding any newly restricted action while containment is active requires a new, explicit authorization and appropriate independent review; never silently add restrictions under an old authorization.
- **Reasoning (analysis, not founder quotation):** Protects organizational autonomy from unnoticed scope expansion while retaining a reviewed path to handle newly identified threats.
- **Dependencies:** D-ORG-029 (limited containment), D-ORG-030 (authorized security authority and independent oversight), D-ORG-031 (review/renewal), D-ORG-032 (hard expiry; no silent extension), D-ORG-033 (incident-specific action set).
- **Acceptance examples:** (1) An existing restriction on ownership transfer does not also block administrator grants unless those actions were explicitly included; (2) new grant restriction requires explicit supplemental approval and review; (3) a rejected/unfinished widening request does not change the action set; (4) unrelated booking operations continue; (5) a widening request cannot silently reset the original restriction's expiry or convert an expired restriction into a new one.
- **NOT approved:** Who may narrow or remove a subset of restrictions early; whether removal requires independent review; exact notice, appeal and audit design; specific action taxonomy; emergency mechanisms; numerical deadlines; MVP implementation. Do not infer that narrowing is permitted without review or that it is prohibited.

## D-ORG-035 — Early narrowing of an active containment scope
- **Status:** OPEN QUESTION, no approved option.
- **Question:** When evidence shows one restricted high-risk action is no longer implicated, who may narrow the live containment scope before hard expiry, and does that require independent review?
- **Option A — PROPOSED (recommended):** A documented request to narrow scope, with independent authorization before release of a restriction; preserve unaffected original restrictions, hard expiry and audit history.
- **Option B — PROPOSED:** Authorized security officer may narrow immediately on documented grounds, with independent retrospective review and accountability.
- **Option C — PROPOSED:** No early narrowing; any originally selected action restriction remains until hard expiry or a wholly new reviewed authorization.
- **Boundary:** D-ORG-030 already requires independent review of *lifting* restrictions; the next decision should implement that boundary, not silently weaken it. Emergency response and numerical limits remain OPEN.

## Latest authoritative checkpoint — 2026-11-07 (supersedes prior checkpoints)
- **CONFIRMED:** D-ORG-001 through D-ORG-034 (34 decisions).
- **OPEN:** D-ORG-035 (governed early narrowing of live incident containment).
- **DEFERRED:** Product MVP scope, technology selection, coding, implementation prompts, final security operational runbooks.


## D-ORG-035 — Early partial narrowing of an authorized containment (FINAL APPROVAL — 2026-11-07)
- **Status:** CONFIRMED. Supersedes the earlier D-ORG-035 OPEN options in this cumulative file.
- **Founder approval (verbatim):** «أوافق على D-ORG-035: يجوز تقليص نطاق الاحتواء بإزالة إجراءات محددة قبل انتهاء التصريح، بعد طلب مبرر ومراجعة مستقلة وموافقة صريحة، مع استمرار بقية القيود ضمن مددها الأصلية. وثّق القرار ونكمل.»
- **Approved rule:** Before hard expiry, specified administrative-action restrictions may be removed from a live containment only after a documented, justified request, independent review, and explicit approval. Restrictions not selected for removal remain active under their *original* authorized scopes and expiries; no implicit extension or broadened restriction is permitted.
- **Analytical rationale (not founder quote):** Prevent unnecessary continuation of restrictions whose incident-specific justification has ceased, without allowing a unilateral release that could re-expose sensitive actions.
- **Consequences / dependencies:** D-ORG-029 (targeted containment), D-ORG-030 (independent oversight of lifting), D-ORG-032 (original hard expiry), D-ORG-033 (incident-specific action set), D-ORG-034 (independent authorization for widening). Early narrowing is neither a new grant nor a renewal of remaining restrictions.
- **Acceptance examples:** (1) Containment restricts ownership transfer and broad-admin-grant actions; approved early narrowing of broad-admin-grant restriction leaves ownership-transfer restriction unchanged; (2) request pending or rejected leaves all original restrictions in place until separately authorized change or expiry; (3) early release does not grant a permission that was otherwise absent; (4) unchanged restrictions retain original deadlines.
- **OPEN / not approved:** Which named role initiates and approves requests, proof thresholds, notification and audit fields, consequences of overlapping restrictions from other incidents, emergency exceptions, numerical SLA, exact effective-permission UI, MVP.
- **Source comparison (informative only):** ACSC's incident response guidance recommends considering partial versus full containment, system impact, time and duration; NIST SP 800-61r3 addresses integrating response into cyber risk management. Neither defines LAFTA's approval workflow.

## D-ORG-036 — Overlapping restrictions across incidents (OPEN QUESTION)
- **Question:** If the same administrative action is independently restricted under multiple incidents/authorizations, what happens when one incident's restriction is narrowed or expires?
- **A — PROPOSED / recommended:** Each valid restriction remains independently effective; lifting one does not lift another. Effective action availability is reassessed against all active applicable restrictions and underlying permissions.
- **B — PROPOSED:** Combine overlapping restrictions into one coordinated containment whose changes are managed together, with additional governance required.
- **C — PROPOSED:** Make overlapping restrictions mutually exclusive and require resolution/replacement before adding a second containment.
- **Status:** No option approved.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..D-ORG-035 (35 decisions).
- **OPEN:** D-ORG-036 (interaction of overlapping incident restrictions).
- **Historical notes:** Earlier OPEN and checkpoint references for D-ORG-035 in this cumulative file are superseded.
- **DEFERRED:** Technology/database/code, implementation prompts, MVP sequencing, detailed runbooks.


## D-ORG-036 — Independent overlapping incident restrictions (FINAL APPROVAL — 2026-11-07)
- **Status:** CONFIRMED. Supersedes the earlier D-ORG-036 OPEN question/options above.
- **Founder approval (verbatim):** «أوافق على D-ORG-036: القيود الأمنية الناتجة عن حوادث أو تصاريح مستقلة تظل مستقلة، ورفع أو انتهاء أحدها لا يرفع القيود الأخرى السارية على نفس الإجراء. وثّق القرار ونكمل.»
- **Approved rule:** Incident- or authorization-specific restrictions remain independently effective. Lifting, narrowing, or expiry of one does not terminate any other valid, applicable restriction on the same administrative action. Effective access still requires a valid grant and no applicable restriction or explicit denial.
- **Product rationale (inferred, not user quote):** Preserve distinct evidence, oversight and expiry for each incident; avoid unintentionally reopening a high-risk action when another independently justified restriction remains.
- **Consequences:** One action may show multiple active block reasons; releasing one restriction is not an access grant or cancellation of another. Each restriction retains independent expiry and its own review/approval history.
- **Acceptance examples:** (1) Ownership transfer blocked by incidents A and B: A expires, B stays -> transfer remains blocked; (2) A and B both expire, user lacks ALLOW -> denied; (3) A and B both lifted and valid ALLOW exists, no other deny -> eligible under ordinary authorization; (4) a branch- or product-specific restriction does not automatically cover unrelated scope.
- **OPEN (not approved):** D-ORG-037 — How to show multiple restriction reasons, separate deadlines, and appeal routes to authorized users without exposing confidential incident details; audit schema, notification behavior, cross-scope evaluation specifics, MVP.
- **References for comparative guidance only:** NIST SP 800-61r3 incident management; OWASP Authorization Cheat Sheet on deny-by-default and least privilege. Neither prescribes LAFTA's independent-restriction policy.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..D-ORG-036 (36 decisions).
- **OPEN:** D-ORG-037 — How authorized users should see overlapping active restrictions and actionable reasons without disclosing sensitive case information.
- **DEFERRED:** Exact UX, data model, implementation, MVP prioritization, final operational security procedures.


## D-ORG-037 — Role-appropriate visibility of active security restrictions (FINAL APPROVAL — 2026-11-07)
- **Status:** CONFIRMED. Supersedes the earlier D-ORG-037 OPEN question.
- **Founder approval (verbatim):** «أوافق على D-ORG-037: LAFTA يوضح وجود القيود الأمنية السارية وأسباب المنع بالمستوى المناسب لصلاحيات المستخدم، مع حماية الأدلة والتفاصيل الحساسة، وإتاحة تفاصيل أوسع للمخوّلين فقط. وثّق القرار ونكمل.»
- **Approved rule:** LAFTA tells users that applicable active security restrictions prevent a requested action and gives reasons at a detail level appropriate to that user's authorization. Case evidence and sensitive incident details stay protected; only separately authorized personnel may see more detailed information.
- **Rationale (product analysis, not founder quotation):** Make blocked actions understandable and support legitimate follow-up without exposing investigation evidence or widening permissions.
- **Dependencies:** D-ORG-017 (deny evaluation); D-ORG-018 (explicit scope); D-ORG-024 and 027 (confidential recovery data); D-ORG-032 (hard expiry); D-ORG-036 (independent overlapping blocks).
- **Illustrative acceptance checks (not final UI):** (1) A user attempting a restricted action receives a comprehensible restricted-action message; (2) a user with relevant authorization gets permitted high-level reason(s) for the continuing block; (3) a different user's lack of case-view permission does not expose identities, evidence or investigation text; (4) removal of restriction A while B remains shows the action still restricted; (5) a viewer across another organization cannot enumerate restricted incidents or evidence.
- **Not approved:** Exact labels and fields; whether number of restrictions, expiry dates, incident IDs or appeal routes are shown at each level; roles with expanded access; notifications, legal disclosure and detailed audit model; MVP inclusion.
- **Comparative research only:** OWASP Authorization Cheat Sheet advises least privilege, deny-by-default and avoiding sensitive detail in failed-access error messages; NIST SP 800-61 Rev. 3 provides incident-management context. Neither dictates LAFTA's exact visibility matrix.

## D-ORG-038 — Company right to request review of a security restriction (OPEN QUESTION)
- **Question:** Should a suitably authorized company representative be able to request reconsideration/appeal of an active security restriction, without the request automatically lifting or extending it?
- **A — PROPOSED (recommended):** Allow a documented request for review via a restricted, permission-scoped path; keep the restriction in effect under its *existing* authorization, scope and hard expiry while the request is evaluated. Any early release follows D-ORG-035 independent approval.
- **B — PROPOSED:** Requests must go to LAFTA support outside the company's management interface.
- **C — PROPOSED:** No explicit company-initiated review request; only LAFTA's scheduled independent review can reassess.
- **Open boundaries:** Who may request, confidentiality of case evidence, safeguards against abusive repeat requests, response SLA, notification, dispute/legal pathways, what happens after expiry. No automatic suspension, renewal or approval implied.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..037 (37 decisions). Historical OPEN entries are superseded where explicitly approved.
- **OPEN:** D-ORG-038 — Organization-initiated request for review/appeal of restrictions.
- **DEFERRED:** Exact UX/access matrix and notifications, MVP timing, implementation and technical stack.


## D-ORG-038 — Authorized organization request for review of an active security restriction (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes earlier D-ORG-038 OPEN question and alternatives.
- **Founder approval (verbatim):** «أوافق على D-ORG-038: الشخص المخوّل داخل الشركة يقدر يقدم طلبًا موثقًا لإعادة مراجعة قيد أمني ساري، دون رفع القيد أو تمديده تلقائيًا، وأي تقليص يحتاج مراجعة مستقلة وموافقة صريحة وفق D-ORG-035. وثّق القرار ونكمل.»
- **Confirmed rule:** A suitably authorized person within an organization may submit a documented request to reconsider an *active* security restriction. Submission does not automatically lift, suspend, expand, or renew any restriction, and has no effect on the original hard expiry. Any early partial lifting remains subject to a justified request, independent review and explicit approval per D-ORG-035.
- **Analytical rationale (not a founder quote):** Provide a traceable route to supply newly available evidence and challenge potentially unnecessary restrictions, while preventing the requesting party from self-authorizing removal or changing incident containment.
- **Dependencies:** D-ORG-017/018 (authorization and explicit scope), D-ORG-030 (independent oversight), D-ORG-032 (hard expiry), D-ORG-035 (independent approval for narrowing), D-ORG-037 (permission-appropriate case disclosure).
- **Acceptance examples (conceptual, not implementation):** (1) Authorized organization user submits a reason and reference to an active restriction; request is recorded without changing effective restrictions; (2) unauthorized employee cannot file in the organization's name; (3) active independent restriction B remains after independent approval releases A; (4) an unanswered request cannot prolong an expiring restriction; (5) submitting a request does not grant access to confidential evidence.
- **OPEN:** Who precisely qualifies to request during ownership/admin dispute (D-ORG-039); requester eligibility outside the organization, evidence fields, confidentiality, duplicate/abusive requests, feedback visibility, response targets, notifications, audit retention, legal pathways and MVP sequencing.
- **Research comparison only:** OWASP Authorization Cheat Sheet recommends deny-by-default and least privilege; NIST SP 800-61r3 discusses incident coordination and communications. Neither mandates LAFTA's review-request workflow.

## D-ORG-039 — Eligibility to request review during an ownership/admin dispute (OPEN QUESTION)
- **Question:** When company ownership or a recovered administrator's legitimacy is in dispute, who may initiate reconsideration without inadvertently expanding access or disclosing case evidence?
- **A — PROPOSED (recommended):** Existing in-organization users need a separate explicit *request-review* permission in the affected organization/scope; a contested actor does not gain that permission merely by claiming ownership. External claimants are handled via an independently scoped dispute/recovery intake (not presumed to have company access).
- **B — PROPOSED:** Any existing organization administrator may file, even if their own administrative authority is disputed; further authorization of the request reviewer is separate.
- **C — PROPOSED:** During ownership dispute, no in-organization requests; all parties go through a case intake reviewed by LAFTA support under D-ORG-024/025.
- **Not approved:** Exact eligibility rules, relationship between review and recovery cases, evidence handling, anti-harassment measures, UI, MFA, legal dispute process.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..038 (38 decisions). Older OPEN entries are historical and superseded by explicit approvals.
- **OPEN:** D-ORG-039 — requesting review during contested ownership/admin control. No option selected.
- **DEFERRED:** detailed UI, time targets, technical implementation, MVP classification, code and handoff prompts.


## D-ORG-039 — Scoped organization requests and separate external dispute intake (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes the earlier OPEN D-ORG-039 options.
- **Founder approval (verbatim):** «أوافق على D-ORG-039: طلب مراجعة القيود من داخل الشركة يتطلب صلاحية صريحة ضمن نطاقها، والأطراف الخارجية أو مدّعو الملكية يستخدمون مسار نزاع أو استعادة منفصلًا، دون منحهم دخولًا إداريًا بمجرد الادعاء. وثّق القرار ونكمل.»
- **Confirmed decision:** Internal submission of a restriction-review request requires an explicit valid permission scoped to the relevant organization. External parties/ownership claimants use an independent dispute or recovery intake without receiving access to organization administration merely by asserting ownership. Neither route by itself changes restrictions, reveals evidence, or decides ownership (D-ORG-038,037,032).
- **Analytical rationale (not user's stated rationale):** Allow disputes and evidence to be heard without relying on a disputed party's self-asserted authority, maintaining least privilege and tenant isolation.
- **Consequences:** Separate requester eligibility and intake mechanisms at the product/permission level; case evidence and review authority must remain separately governed.
- **Dependencies:** D-ORG-017/018 (effective access), D-ORG-021 (delegation boundary), D-ORG-023..028 (recovery/dispute controls), D-ORG-037/038 (disclosure and request-review effect).
- **Acceptance examples:** An authorized organization member may submit a review request; an unauthorized employee cannot; an outside claimant may file using the separate intake but cannot view the organization's dashboard; submission of either does not lift security containment; claims remain unproven until evaluated.
- **Not decided:** The identity/standing proof for external claimants, whether challenged active admins keep a currently valid review-request right, dispute case grouping, repeated/malicious request mitigation, notices, exact UI, legal dispute procedures, MVP or technology.
- **Reference check:** OWASP Authorization Cheat Sheet distinguishes identity verification from authorization and recommends least privilege/deny by default; this source does not prescribe LAFTA's particular dispute channels.

## D-ORG-040 — Multiple submissions in one ownership dispute (OPEN QUESTION)
- **Question:** When more than one party repeatedly submits claims about the same organization and underlying conflict, how are submissions tracked without restricting the right to provide new evidence or leaking other claimants' information?
- **A — PROPOSED (recommended):** One logically coordinated dispute case with individually identified submissions/evidence from each party and access separated per party; duplicate submissions are attached/flagged, not silently dismissed. No claimant can view another party's confidential evidence by default.
- **B — PROPOSED:** Every submission creates a separate unlinked case for independent treatment.
- **C — PROPOSED:** Only one active claim is accepted at a time; later ones wait until closure.
- **Open boundaries:** Who may recognize case equivalence, sensitive data sharing, rights to challenge, abuse control, notifications, service targets, identity checks and legal decisions.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..039 (39 decisions); prior OPEN mentions for D-ORG-039 are superseded by explicit approval.
- **OPEN:** D-ORG-040 — coordinating multiple claims and duplicate submissions during the same dispute.
- **DEFERRED:** detailed UX, evidence access matrix, implementation and MVP scope.


## D-ORG-040 — Coordinated ownership dispute case with segregated submissions (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes earlier D-ORG-040 OPEN alternatives.
- **Founder approval (verbatim):** «أوافق على D-ORG-040: تُدار الادعاءات والطلبات المتعلقة بنفس نزاع ملكية الشركة ضمن قضية نزاع موحّدة، مع فصل مشاركات وأدلة كل طرف وصلاحيات الاطلاع، دون منح أي طرف وصولًا لأدلة الآخرين تلقائيًا. وثّق القرار ونكمل.»
- **Confirmed rule:** Claims and submissions about the *same* organization's *same underlying ownership dispute* are coordinated in one dispute case. Each claimant's submissions and evidence remain distinguishable, and access is separately authorized per person/evidence. Case grouping does **not** give a party automatic access to another party's documents, personal data, or privileged case details.
- **Analytical rationale (not founder quotation):** Reduce fragmented review, repeated evidence requests, and contradictory outcomes while preserving claimant confidentiality and effective tenant boundaries.
- **Consequences:** A case is a coordination boundary, not a blanket authorization scope. Every new submission must retain its source and claimant attribution; case reviewers need explicit evidence access. Case grouping must not change active security restrictions, decide legal ownership, or grant dashboard access.
- **Conceptual acceptance checks:** (1) Two submissions about one identifiable ownership dispute can be seen under the same authorized case by qualified reviewers; (2) evidence from claimant A is not auto-visible to claimant B; (3) a subsequent document is attributable to its submitting party; (4) users from other organizations cannot discover case evidence; (5) duplicate submission does not automatically cancel an evidentiary claim; (6) case grouping does not alter an existing containment hard expiry.
- **Dependencies:** D-ORG-023..028 (recovery/independent review), D-ORG-037 (permission-aware disclosure), D-ORG-038/039 (submission pathways), D-ORG-017/018 (deny and explicit scope).
- **Still OPEN:** Case matching criteria; who may link, unlink or split cases; handling a mistaken merge; retention and evidence versions; abuse/rate limiting; rights to contest; legal standing; final reviewer privileges; MVP timing and technology.
- **External research comparison only:** OWASP Authorization Cheat Sheet argues least privilege and deny by default; NIST SP 800-61r3 provides incident coordination context. Neither mandates LAFTA's case grouping rule.

## D-ORG-041 — Authority and safeguards for linking submissions to a dispute case (OPEN QUESTION)
- **Question:** Who may decide that a new submission relates to an existing ownership dispute and link it to the same case, without automatic disclosure or erroneous merging?
- **A — PROPOSED (recommended):** An explicitly authorized case reviewer makes the linkage, with reason recorded, preserving per-submission identity/evidence isolation and a controlled correction path for mistaken linkage. Intake can suggest potential matches, but does not merge automatically.
- **B — PROPOSED:** Automatic linkage by organization identity or similarity, with optional later human correction.
- **C — PROPOSED:** Any authorized support intake operator can link submissions without additional case-scoped authority, subject to audit afterward.
- **Not decided:** Exact evidence/case matching fields, case link visibility, correction/splitting process, external notifications, service levels, reviewer assignment, document retention, MVP.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..040 (40 decisions). Earlier OPEN entries for D-ORG-040 are superseded.
- **OPEN:** D-ORG-041 — who may link distinct submissions into a single dispute case and safeguards against incorrect linking.
- **DEFERRED:** Detailed UX, implementation, technology stack, legal dispute process, MVP scope.


## D-ORG-041 — Authorized linkage of dispute submissions (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes preceding D-ORG-041 OPEN options.
- **Founder approval (verbatim):** «أوافق على D-ORG-041: ربط طلب جديد بقضية نزاع قائمة يتم بواسطة مراجع مخوّل، بعد التحقق من تعلقه بنفس النزاع وتوثيق سبب الربط، مع وجود مسار لتصحيح الربط الخاطئ، ودون توسيع صلاحيات الاطلاع تلقائيًا. وثّق القرار ونكمل.»
- **Confirmed decision:** Only an explicitly authorized reviewer may link a new submission to an existing ownership-dispute case, after verifying that it concerns the same underlying dispute and documenting the reason. A controlled correction path for mistaken case linkage must exist. Linking does not automatically widen anyone's rights to view evidence or submissions.
- **Analytical rationale (not a founder quote):** Prevent erroneous associations, cross-claimant disclosure, and divergent case conclusions while retaining traceability.
- **Implications:** Distinguish `case coordination`, `submission provenance`, and `evidence access`. Record linkage actor and rationale at the product-policy level. Mere association with the same organization is not sufficient to merge disputes.
- **Acceptance examples:** (1) A reviewer with specific authority can link two submissions on the same dispute after recording why; (2) an intake operator without that authority cannot finalize linkage; (3) submissions about different issues in the same organization are not assumed equivalent; (4) linking A's submission does not give B rights to A's evidence; (5) an incorrect linkage can be submitted for correction without silently deleting evidence history; (6) neither linking nor correction changes security restrictions or resolves ownership.
- **Dependencies:** D-ORG-017/018 (authorization), D-ORG-023..028 (recovery and evidence safeguards), D-ORG-039/040 (dispute pathways and unified case).
- **OPEN — next single decision D-ORG-042:** What correction behavior is allowed when a submission was linked to the wrong dispute case? Options include authorized unlink/reassociate with immutable audit trail, or correction through independent review, or treating the mistake as a permanently linked record with cross-reference. No choice approved.
- **Still OPEN/DEFERRED:** Exact matching criteria, who may approve correction, prior exposure incident handling, claimant notices, evidence retention and redaction, appeal rights, MVP, stack, code.
- **External reference comparison only:** OWASP Authorization guidance endorses object-level authorization and least privilege, but does not prescribe LAFTA's dispute-linking policy.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..041 (41 decisions); older OPEN references to D-ORG-041 are historical.
- **OPEN:** D-ORG-042 — correction of a wrongly linked submission across ownership dispute cases.
- **DEFERRED:** Technical implementation and handoff prompts.


## D-ORG-042 — Correcting erroneous dispute-case linkage (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes historical D-ORG-042 OPEN alternatives.
- **Founder approval (verbatim):** «أوافق على D-ORG-042: تصحيح الربط الخاطئ بين الطلبات وقضايا النزاع يكون بواسطة مراجع مخوّل بعد التحقق وتسجيل السبب، مع الحفاظ على تاريخ الربط والأدلة، وإعادة تقييم صلاحيات الاطلاع، وفحص أي كشف محتمل غير مصرح به. وثّق القرار ونكمل.»
- **Decision:** An authorized reviewer can correct an erroneously linked submission after checking the error and recording the correction rationale. Preserve the original linkage history and the evidence's original source/attribution. Re-evaluate viewing permissions for affected submissions and evidence, and examine possible unauthorized exposure caused by the mistake.
- **Analytical rationale (not founder quotation):** Restore correct case coordination without destroying auditability or overlooking the confidentiality effects of incorrect associations.
- **Constraints:** A correction does not automatically resolve the ownership dispute, grant evidence access to parties, remove evidence history, or retroactively undo any previous viewing. Investigation of *possible* disclosure is not a declaration that a breach occurred. Current incident handling and permissions remain subject to D-ORG-017/018, D-ORG-027, D-ORG-040/041.
- **Conceptual acceptance checks:** (1) authorized reviewer can correct a confirmed mistaken link and record why; (2) original link, correction actor and time remain traceable; (3) document provenance survives move; (4) affected access is reassessed rather than copied from either case by default; (5) potential prior access triggers an exposure assessment; (6) unrelated dispute restrictions and containment expiry are unchanged.
- **Dependencies:** D-ORG-017/018 (permissions); D-ORG-027/037 (sensitive evidence); D-ORG-040/041 (case grouping/link authority).
- **Still OPEN:** exact correction authority matrix, whether some high-risk corrections need additional approval, evidence retention details, proof of prior access, breach determination and notification, audit UX, MVP and implementation.

## D-ORG-043 — Suspected unauthorized access following a mistaken linkage (OPEN QUESTION)
- **Question:** When the correction review identifies a plausible *risk* of unauthorized evidence access, should LAFTA open a separate, controlled security assessment immediately, or await confirmation of actual exposure?
- **A — PROPOSED (recommended):** Open a separately tracked security assessment upon credible suspicion and restrict unnecessary further access to the affected evidence while preserving authorized investigation; do not label the case a confirmed disclosure until verified.
- **B — PROPOSED:** First establish actual unauthorized viewing; only then open a security incident.
- **C — PROPOSED:** Leave assessment entirely within the case-correction process with no distinct security review.
- **Not decided:** evidence of access threshold, incident classification, reviewer authority, notification eligibility/timing, legal obligations, timeframe, technical implementation.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..042 (42 decisions). Earlier OPEN references are historical.
- **OPEN:** D-ORG-043 — handling credible suspected unauthorized evidence access after wrong case linkage.
- **DEFERRED:** detailed UX, implementation, handoff prompts, MVP scope.


## D-ORG-043 — Credible suspected exposure after erroneous case linkage (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes the prior D-ORG-043 OPEN alternatives.
- **Founder approval (verbatim):** «أوافق على D-ORG-043: عند وجود مؤشرات جدية لاحتمال كشف أدلة لغير المصرح لهم بسبب ربط خاطئ، نفتح تقييمًا أمنيًا منفصلًا ونقيّد الوصول غير الضروري للأدلة المتأثرة مع الحفاظ على الوصول المصرح للتحقيق، دون اعتبار الاشتباه تسريبًا مؤكدًا. وثّق القرار ونكمل.»
- **Decision:** When credible indicators suggest that a wrongly linked dispute-case submission may have exposed evidence to unauthorized people, open a **separately tracked security assessment**. Restrict unnecessary further access to the affected evidence while retaining authorized investigative access. The suspicion alone is **not** a confirmed disclosure.
- **Analytical rationale (not a founder quotation):** Distinguish remediation of an incorrect linkage from assessing a possible confidentiality incident; react to material indicators before proof is conclusive without incorrectly declaring a breach.
- **Authorized boundaries:** No blanket freeze of company operations; do not automatically grant claimant/reviewer access to another party's materials. Preserve case/evidence provenance, earlier linkage history and access-review traces under D-ORG-040..042. More intrusive administrative containment, if contemplated, remains subject to D-ORG-029..036; this decision is not a new unrestricted containment authority.
- **Acceptance examples:** (1) credible signs of unauthorized evidence visibility -> separate security assessment; (2) authorized investigators retain necessary access; (3) unrelated parties do not receive access; (4) suspect case remains labeled suspected until evidence supports a more definitive conclusion; (5) linkage correction remains traceable and distinct from assessment; (6) evidence of no access, indeterminate evidence, and proven unauthorized access are not silently conflated.
- **Dependencies:** D-ORG-017/018, 024/027, 037, 040..042.
- **Still OPEN:** threshold and owner for opening an assessment, final investigation outcome categories, proof standards, severity, notification and legal duties, evidence retention and access logging details, MVP scope, technical design.
- **External comparison only:** NIST SP 800-61 Rev. 3 treats adverse event analysis and incident determination as risk-managed processes; OWASP Authorization guidance emphasizes minimum necessary access. Neither source establishes this specific LAFTA decision.

## D-ORG-044 — Outcome classification for a suspected evidence exposure (OPEN QUESTION)
- **Question:** At the end of a separate security assessment, how should LAFTA distinguish evidence indicating no unauthorized access, an inconclusive assessment, and a confirmed unauthorized disclosure?
- **A — PROPOSED:** Explicitly distinguish *no evidence found (not proof of impossibility)*, *inconclusive*, and *confirmed unauthorized disclosure*, preserving reasons and supporting evidence; notification and legal consequences remain separate decisions.
- **B — PROPOSED:** Binary confirmed/not confirmed, with inconclusive grouped under not confirmed.
- **C — PROPOSED:** Keep one generic 'assessment completed' status, with findings only in private notes.
- **Not approved:** Any final outcome classification, severity, notice obligation or SLA.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..043 (43 decisions); earlier OPEN mentions of D-ORG-043 are historical.
- **OPEN:** D-ORG-044 — classification of the results of a suspected exposure security assessment.
- **DEFERRED:** Implementation, technical stack, MVP commitment, Claude handoff.


## D-ORG-044 — Classification of suspected evidence-disclosure assessment outcomes (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes the historical D-ORG-044 OPEN alternatives above.
- **Founder approval (verbatim):** «أوافق على D-ORG-044: نتائج تقييم احتمال كشف الأدلة تُصنّف إلى عدم العثور على دليل، أو نتيجة غير حاسمة، أو كشف غير مصرح به مؤكد، مع تسجيل الأدلة والمبررات وعدم اعتبار غياب الدليل إثباتًا قاطعًا لعدم الكشف. وثّق القرار ونكمل.»
- **Confirmed decision:** A completed assessment of suspected unauthorized evidence exposure must distinguish three findings: **No Evidence Found** (no evidence of disclosure was found, NOT conclusive proof that no disclosure occurred); **Inconclusive** (available evidence is insufficient to confirm or rule out disclosure); and **Confirmed Unauthorized Disclosure** (sufficient supporting evidence establishes unauthorized disclosure). Record the evidence and reasoning supporting the selected finding.
- **Analytical rationale (not a founder quote):** Avoid mistaking missing logs or uncertain evidence for proven non-exposure; preserve an honest factual basis for subsequent risk, remediation and notification decisions.
- **Boundaries:** This is an outcome *classification* decision only; it does not approve automatic closure, change authorized access, declare regulatory reportability, prescribe proof thresholds, require notices, or set investigation deadlines. An inconclusive finding must not silently be called safe or confirmed.
- **Acceptance scenarios:** (1) Investigators find no indication after a complete available-evidence review -> No Evidence Found with explicit limitations; (2) logs missing or accounts contradict one another -> Inconclusive if proof insufficient; (3) reliable evidence of unauthorized viewing -> Confirmed Unauthorized Disclosure; (4) each outcome has a recorded explanation and evidence references; (5) findings can be reviewed if new material evidence emerges, subject to a later decision on reclassification.
- **Dependencies:** D-ORG-027 (evidence limits), D-ORG-037 (role-based disclosure), D-ORG-040..043 (case linkage, remediation and assessment).
- **OPEN — D-ORG-045:** What is the follow-up handling of an **Inconclusive** assessment: retain active risk review, close with documented residual risk, or use risk-based decision authority? No option approved.
- **Still OPEN/DEFERRED:** Evidence sufficiency standards, assessment owner and approval roles, whether/when findings can be revised, notification and legal obligations, severity, duration, exact workflow, MVP, implementation.
- **External context, not authority for the decision:** NIST SP 800-61 Rev.3 supports evidence-driven incident analysis; ICO guidance notes that risk assessment can evolve as information is obtained and that incomplete information may require phased response. Jurisdiction-specific obligations are not selected for LAFTA here.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..044 (44 decisions); previous D-ORG-044 OPEN entries are historical.
- **OPEN:** D-ORG-045 — treatment of an inconclusive security assessment and residual uncertainty.
- **DEFERRED:** MVP, technical design and implementation prompts.


## D-ORG-045 — Inconclusive exposure finding and residual-risk follow-up (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes earlier OPEN alternatives for D-ORG-045.
- **Founder approval (verbatim):** «أوافق على D-ORG-045: نتيجة Inconclusive تظل موثقة كما هي، ويُتخذ قرار منفصل بالمراجعة أو المتابعة أو الإغلاق بناءً على تقييم موثق للمخاطر المتبقية بواسطة جهة مخوّلة، دون اعتبار الإغلاق إثباتًا لعدم حدوث الكشف. وثّق القرار ونكمل.»
- **Confirmed decision:** Preserve an **Inconclusive** assessment finding unchanged as the evidence-based conclusion. Make a **separate, documented residual-risk decision** on further review, follow-up or closure by an appropriately authorized decision-maker. Closure does **not** establish that exposure did not occur.
- **Analytical rationale (not a founder quotation):** Keep factual uncertainty separate from risk acceptance and operational follow-up; prevent administrative closure from being misrepresented as a negative exposure finding.
- **Non-automatic effects:** No automatic removal of relevant evidence-access safeguards, no upgrade to No Evidence Found, no assumption that notifications are unnecessary, and no change to independent security restrictions. Each requires its own existing or future authority/policy.
- **Acceptance examples:** (1) incomplete access logs -> Inconclusive remains the finding even if documented risk decision closes follow-up; (2) high residual risk -> authorized follow-up may continue; (3) documented closure states evidence limits, residual risk, rationale, actor and decision time; (4) later new evidence triggers reconsideration only under a policy yet to be decided; (5) the decision cannot be interpreted as proving non-disclosure.
- **Dependencies:** D-ORG-027, 037, 042..044; security restrictions under D-ORG-029..036 remain separately governed.
- **Still OPEN:** residual-risk scoring criteria; who can authorize closure and whether independent approval is needed for high-risk cases; follow-up deadlines; notification and legal obligations; evidence retention, and decision changes when new evidence surfaces. No MVP commitment.
- **External comparison only:** NIST SP 800-61 Rev. 3 frames incident response within risk management; ICO guidance notes that assessments may change when further evidence becomes available. These references do not determine LAFTA's specific authorities or closure policy.

## D-ORG-046 — Reopening a completed security assessment on new evidence (OPEN QUESTION)
- **Question:** When material new evidence emerges after an assessment/follow-up decision, should LAFTA reopen the same assessment with a preserved timeline, create a linked reassessment, or record the evidence only until a threshold is met?
- **A — PROPOSED:** An authorized, documented reopening of the same assessment, preserving the original finding, closure rationale and history as historical snapshots; reassessment may lead to a new finding by authorized approval.
- **B — PROPOSED:** Create a separate linked reassessment to preserve a closed assessment's outcome as immutable.
- **C — PROPOSED:** Only reopen after independently validated proof of disclosure.
- **Not decided:** Reopening threshold, authority, notifications, deadlines, evidence model, actual UX, regulatory reporting and implementation.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..045 (45 decisions). Earlier OPEN status notes are historical.
- **OPEN:** D-ORG-046 — how to reassess when new material evidence emerges.
- **DEFERRED:** MVP, system design, technology, coding and execution prompts.


## D-ORG-046 — Reopening a completed security assessment (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes the prior D-ORG-046 OPEN alternatives.
- **Founder approval (verbatim):** «أوافق على D-ORG-046: عند ظهور أدلة جديدة مؤثرة بعد إغلاق تقييم أمني، يمكن إعادة فتح نفس التقييم بواسطة شخص مخوّل مع توثيق السبب والحفاظ على النتائج والأدلة وقرارات الإغلاق السابقة كتاريخ، دون تغيير النتيجة تلقائيًا قبل إعادة التقييم. وثّق القرار ونكمل.»
- **Confirmed decision:** If material new evidence emerges after an assessment has closed, an authorized person can reopen the **same assessment** with a documented reason. Preserve prior findings, evidence, closure decisions and their timeline as historical records. New evidence does not automatically replace the prior finding; reassessment is required before any updated finding.
- **Analytical rationale (not founder quote):** Maintain continuity of one incident investigation while retaining the provenance and meaning of earlier outcomes and risk-acceptance decisions.
- **Dependencies:** D-ORG-042..045; evidence-access restrictions per D-ORG-027, 037 and 043, and independently valid security restrictions remain governed by D-ORG-029..036.
- **Acceptance scenarios:** (1) Closed Inconclusive investigation gets material new access log: authorized reviewer reopens with a stated reason; (2) original Inconclusive finding and closure rationale remain visible to appropriately authorized reviewers as historical; (3) evidence is reviewed before a new finding can be recorded; (4) a weak or redundant document is not assumed to be materially new; (5) reopening alone neither confirms disclosure nor lifts/imposes unrelated restrictions.
- **Not approved:** Materiality threshold, who precisely can reopen, whether certain high-risk reopenings need independent authorization, timing, notifications, handling superseded findings, retention periods, regulatory reporting, MVP and implementation.

## D-ORG-047 — Authority and safeguards for reopening a closed security assessment (OPEN QUESTION)
- **Question:** How should approval to reopen be delegated when the new evidence could affect a previously approved high-risk finding or residual-risk closure?
- **A — PROPOSED:** Reopening is an explicitly scoped reviewer permission, with independent approval for defined high-risk or conflict-of-interest circumstances; precise triggers TBD.
- **B — PROPOSED:** Every reopening needs separate independent approval regardless of sensitivity.
- **C — PROPOSED:** Any reviewer assigned to the case may reopen without additional approval (with auditing).
- **Unresolved:** Criteria for high risk/conflicts, permission owners, independence criteria, notification and workflow.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..046 (46 decisions). Earlier D-ORG-046 OPEN text is historical.
- **OPEN:** D-ORG-047 (reopening authority and risk-sensitive approval).
- **DEFERRED:** Detailed UX, SLAs, proof thresholds, legal notifications, technical stack, implementation and Claude prompts.


## D-ORG-047 — Risk-sensitive authorization to reopen a closed security assessment (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes earlier D-ORG-047 OPEN alternatives.
- **Founder approval (verbatim):** «أوافق على D-ORG-047: إعادة فتح التقييم الأمني المغلق تكون بصلاحية صريحة ومحددة النطاق، مع اشتراط اعتماد مستقل إضافي للحالات عالية الخطورة أو وجود تضارب مصالح، دون فرض الاعتماد المستقل على كل الحالات العادية. وثّق القرار ونكمل.»
- **Confirmed decision:** Reopening a closed security assessment requires an **explicit, scoped permission**. **High-risk cases or cases involving a conflict of interest additionally require independent approval**, without applying independent approval to every routine reopening.
- **Analytical rationale (not founder quote):** Preserve speedy routine response while preventing unilateral review of sensitive, disputed, or conflicted assessments. Respect previously approved access scopes and independence protections.
- **Dependencies:** D-ORG-013 (separate permissions), D-ORG-017..021 (permission rules and delegated authority), D-ORG-025..028 (independent approval and conflicts), D-ORG-044..046 (assessment outcomes, closure and historical reopening).
- **Acceptance scenarios:** (1) Normal material-new-evidence case: explicitly scoped person can authorize reopening; (2) high-risk case: independent approval needed in addition to scoped authority; (3) conflict-of-interest case: conflicted actor cannot supply independent approval; (4) reopening preserves prior findings, evidence and closure history, and does not automatically alter finding or unrelated restrictions; (5) absent scope: refuse regardless of apparent role name.
- **Not approved:** Definition of high risk, conflict-detection criteria, appointment of independent approvers, fallback where no independent approver is available, notification, deadlines, regulatory reporting, detailed UX or technical implementation.
- **External comparison only:** NIST SP 800-61 Rev.3 supports incorporating response decisions into risk management; OWASP Authorization Cheat Sheet discusses least privilege, scope and deny-by-default. Neither mandates LAFTA's exact two-tier reopening rule.

## D-ORG-048 — Triggers for high-risk classification when reopening (OPEN QUESTION)
- **Question:** What product-level criteria make a reopening high-risk and therefore invoke the independent-approval requirement of D-ORG-047?
- **A — PROPOSED:** Start with a limited, clearly published set of high-risk triggers (e.g., credible impact on organizational control, sensitive evidence, major third-party harm, or disputed assessments) and require documented risk escalation for additional cases. Exact thresholds remain OPEN.
- **B — PROPOSED:** Evaluate all reopening requests individually against a discretionary risk judgment, without a predefined trigger list.
- **C — PROPOSED:** Treat every assessment linked to security incidents as high-risk regardless of consequence.
- **Not decided:** Final trigger definitions and thresholds, severity scores, review SLA, notification, legal duties, MVP.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..047 (47 decisions). Earlier OPEN text for D-ORG-047 is historical.
- **OPEN:** D-ORG-048 — high-risk triggers for reopened assessments.
- **DEFERRED:** MVP, coding, technology and execution prompts.


## D-ORG-048 — Clear high-risk reopening criteria with documented exceptional escalation (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes earlier D-ORG-048 OPEN alternatives.
- **Founder approval (verbatim):** «أوافق على D-ORG-048: تصنيف إعادة فتح التقييمات الأمنية كحالات عالية الخطورة يعتمد على معايير واضحة ومحددة، مع إمكانية تصعيد حالات استثنائية عند وجود مخاطر موثقة خارج المعايير، دون اعتماد حدود الخطورة التفصيلية بعد. وثّق القرار ونكمل.»
- **Confirmed decision:** Whether reopening a closed security assessment is high-risk must be determined using **clear, defined criteria**, while allowing **exceptional escalation for documented risks outside those criteria**. No specific risk triggers, thresholds, severities or numerical cutoffs are approved yet.
- **Analytical rationale (not founder quote):** Consistent and explainable classifications, with room to identify unusual material risk without pretending to have exhaustively predicted future threats; independent approval continues to apply to high-risk and conflict-of-interest cases under D-ORG-047.
- **Consequence:** Risk-classification reasons must be explainable and auditable at the product-policy level; source of authority for escalation and safeguards against misuse remain OPEN. This is not a technology decision or MVP commitment.
- **Not approved:** Exact high-risk factors/thresholds; impact/likelihood scoring, who sets or overrides severity, severity change after new evidence, response deadlines, notices, legal reporting, UI.
- **External context only:** NIST SP 800-61 Rev.3 discusses risk-based prioritization; OWASP Risk Rating Methodology discusses likelihood and impact. LAFTA has not adopted either model or their numbers.

## D-ORG-049 — First class of concrete high-risk criteria (OPEN QUESTION)
- **Question:** Should credible risk to organizational administrative control/ownership be an explicit high-risk trigger for reopening an assessment, even when proof of compromise is incomplete?
- **A — PROPOSED:** Treat *credible, evidence-supported potential impact on ownership or effective top-level administrative control* as high-risk; escalate for independent approval before reopening. Mere unsupported allegation is insufficient.
- **B — PROPOSED:** Only classify as high-risk when unauthorized control change is already confirmed.
- **C — PROPOSED:** Evaluate administrative-control impact alongside other risk factors without making it a named trigger yet.
- **Open:** Define credible-evidence standards, severity boundaries, who classifies and challenges, and effects on existing restrictions.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..048 (48 decisions). Older D-ORG-048 OPEN text is historical.
- **OPEN:** D-ORG-049 — high-risk trigger involving organizational control/ownership.
- **DEFERRED:** Other detailed high-risk criteria, numeric thresholds, MVP, stack, code and implementation handoff.


## D-ORG-049 — Evidence-supported risk to ownership or top-level administrative control (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes the prior D-ORG-049 OPEN alternatives.
- **Founder approval (verbatim):** «أوافق على D-ORG-049: وجود خطر جدي ومدعوم بأدلة على ملكية الشركة أو التحكم الإداري الرئيسي فيها يُعد معيارًا لتصنيف إعادة فتح التقييم الأمني كحالة عالية الخطورة، حتى قبل إثبات الاستيلاء بشكل قاطع، مع عدم اعتبار الادعاءات غير المدعومة كافية بذاتها. وثّق القرار ونكمل.»
- **Confirmed decision:** A **serious, evidence-supported threat to organization ownership or effective top-level administrative control** is an explicit **high-risk trigger** when considering reopening a closed security assessment, even without conclusive proof that takeover occurred. **Unsupported assertions alone are insufficient**.
- **Rationale (analytical, not a founder quote):** Ownership and effective control can govern access to multiple products, branches and users, so credible threats warrant independent oversight before reopening without falsely treating suspicion as confirmed compromise.
- **Dependencies:** D-ORG-017..022 (permissions and administrative protection); D-ORG-023..029 (recovery and disputes); D-ORG-044..048 (assessment findings, reopening authority, risk criteria). D-ORG-047 independent approval applies to high-risk reopenings. This classification **does not itself** grant access, prove ownership, reopen the assessment, or impose new containment.
- **Acceptance examples:** (1) Material access evidence of potentially unauthorized owner-level control -> high-risk reopening classification, independent authorization still required; (2) mere ownership allegation without credible supporting evidence -> this criterion does not trigger on that allegation alone, although other criteria could; (3) a credible but unconfirmed administrative takeover signal -> high-risk, while actual compromise remains unconfirmed; (4) a scope-limited issue unrelated to ownership/control is not automatically classified high-risk by this criterion.
- **OPEN:** What qualifies as credible/serious evidence and who classifies/challenges it; other high-risk triggers; degree thresholds; adjudication in disputed ownership; notifications, independent approver availability, legal duties and technical implementation.
- **External reference (comparison, not binding):** NIST SP 800-61 Rev.3 discusses impact-based incident risk management; OWASP Risk Rating Methodology discusses impact and likelihood. Neither specifies this exact LAFTA trigger.

## D-ORG-050 — Sensitive-personal-data exposure as a separate high-risk reopening trigger (OPEN QUESTION)
- **Question:** Should a serious, evidence-supported possibility of unauthorized exposure of highly sensitive personal information be a standalone high-risk trigger for reopening a closed security assessment, even before the exposure is confirmed?
- **A — PROPOSED:** Yes, where credible signals indicate potentially serious impact; independent authorization under D-ORG-047 applies. Exact data categories, breadth and evidence thresholds remain OPEN.
- **B — PROPOSED:** Only after unauthorized exposure is confirmed.
- **C — PROPOSED:** Treat sensitivity as an input to a broader combined score without a standalone trigger.
- **Not decided:** Category definitions, numerical thresholds, legal notifications, customer-facing messaging, severity model, and MVP.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..049 (**49 decisions**). Earlier D-ORG-049 OPEN text is historical.
- **OPEN:** D-ORG-050 — whether credible serious exposure of highly sensitive personal data is an explicit high-risk reopening trigger.
- **DEFERRED:** Other detailed risk criteria, thresholds, MVP, stack, code, Claude implementation prompts.


## D-ORG-050 — Evidence-supported risk of serious harm from highly sensitive personal-data exposure (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes the earlier D-ORG-050 OPEN alternatives, retained above as historical discussion.
- **Founder approval (verbatim):** «أوافق على D-ORG-050: وجود خطر جدي ومدعوم بأدلة على احتمال كشف غير مصرح به لبيانات شخصية شديدة الحساسية مع ضرر محتمل جسيم يُعد معيارًا لتصنيف إعادة فتح التقييم الأمني كحالة عالية الخطورة، حتى قبل إثبات الكشف، دون اعتماد أنواع البيانات وحدود الضرر التفصيلية بعد. وثّق القرار ونكمل.»
- **Confirmed decision:** A serious, evidence-supported possibility of unauthorized disclosure of **highly sensitive personal data**, **with potentially grave harm**, is a standalone high-risk classification trigger when considering reopening a closed security assessment, even **before unauthorized disclosure is proven**.
- **Guardrails:** Mere unsupported suspicion is not sufficient. High-risk classification is not proof of actual disclosure. Additional independent approval under D-ORG-047 is required for high-risk reopening; classification alone neither reopens the assessment nor grants permission for containment, notification, data access, or any other intervention.
- **Rationale (analysis, not founder-quoted):** Serious harm to individuals justifies independent oversight without collapsing credible risk into a confirmed finding.
- **Dependencies:** D-ORG-027 (evidence minimization); D-ORG-040..043 (case separation and potential exposure); D-ORG-044..048 (assessment findings, reopening, risk criteria); D-ORG-049 (distinct ownership/control trigger).
- **Examples:** (1) Credible evidence of potential exposure of identity documents and grave consequential harm -> this trigger may apply; (2) unsubstantiated allegation alone -> insufficient; (3) confirmed exposure -> investigate and apply the relevant findings rules, not automatically a decision about notifications; (4) ordinary non-sensitive data with no credible serious harm -> not automatically caught by this specific trigger, while other risk rules may apply.
- **OPEN:** Which data types are classified highly sensitive, what constitutes grave harm, evidence sufficiency and who assesses it, volume/combination/context, any jurisdiction-specific obligations, and notification requirements.
- **External comparison (nonbinding):** ICO personal data breach risk guidance weighs data types, consequences, affected individuals and likely harm; NIST SP 800-61 Rev. 3 frames incident response within risk management.

## D-ORG-051 — How LAFTA defines highly sensitive personal data (OPEN QUESTION)
- **Question:** Should LAFTA define a baseline set of especially sensitive personal-data categories with a documented contextual override, rather than deem every personal datum equally sensitive or hardcoding a closed universal list?
- **A — PROPOSED:** Baseline categories + context-based escalation for combinations or situations that can plausibly create grave harm; specific entries and thresholds deferred for further decisions.
- **B — PROPOSED:** Closed fixed category list; only listed classes trigger this sensitivity dimension.
- **C — PROPOSED:** Pure case-by-case assessment without baseline categories.
- **Not decided:** Categories, exact thresholds, harm severity, legal taxonomy, classifiers, disclosure notifications, MVP, technologies.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..050 (**50 decisions**). Earlier OPEN references to D-ORG-050 are historical and superseded.
- **OPEN:** D-ORG-051 — approach to identifying highly sensitive personal data; no actual category list has been approved.
- **DEFERRED:** Detailed harm thresholds, legal reporting decisions, MVP, stack, code, implementation handoff.


## D-ORG-051 — Baseline highly sensitive personal-data categories with contextual escalation (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes the prior D-ORG-051 OPEN alternatives above, retained as historical discussion.
- **Founder approval (verbatim):** «أوافق على D-ORG-051: نعتمد فئات أساسية للبيانات الشخصية شديدة الحساسية، مع إمكانية رفع تصنيف بيانات أخرى حسب السياق أو تجميع البيانات أو الضرر المحتمل، دون اعتماد قائمة الفئات أو حدود الضرر التفصيلية بعد. وثّق القرار ونكمل.»
- **Confirmed decision:** LAFTA will use **baseline categories** of highly sensitive personal data and permit **context-based elevation** for other data when the use context, combination of data, or potential harm justifies it.
- **Analytical rationale (not founder-quoted):** An initial taxonomy supports consistent review, while contextual escalation prevents harmful combinations or circumstances from falling outside a rigid list.
- **Product consequences:** Distinguish data classification from incident severity, evidence sufficiency, confirmed disclosure and legal notification. An elevated data classification **alone** does not establish the separate grave-harm and credible-evidence conditions of D-ORG-050, or grant access to evidence.
- **Dependencies:** D-ORG-027, D-ORG-040..050, especially D-ORG-047 independent authorization, D-ORG-048 risk criteria and D-ORG-050 high-risk exposure trigger.
- **NOT APPROVED:** No concrete baseline category, illustrative example or severity threshold has been adopted. No classification owner, review flow, legal jurisdiction-specific taxonomy, automatic notification, MVP scope or technology decision.
- **External comparison only:** ICO personal-data-breach risk guidance and EDPB breach guidelines discuss the role of the type of data, contextual consequences and combined datasets; these are supporting references, not a predefined LAFTA category list.

## D-ORG-052 — First baseline sensitive-data category (OPEN QUESTION)
- **Question:** Should identity-verification documents and their identifying document details be established as LAFTA's **first baseline category** of highly sensitive personal data, distinguished from ordinary contact information and from authentication secrets?
- **A — PROPOSED:** Treat identity-verification documents and document-specific identifiers as a baseline category; actual data fields and exceptions to be decided separately. The high-risk reopening trigger still requires credible serious exposure risk **and potential grave harm** per D-ORG-050.
- **B — PROPOSED:** Classify identity documents through context-based evaluation only, without pre-designating them as a baseline category.
- **C — PROPOSED:** Review the complete baseline-category taxonomy together before approving any single category.
- **OPEN:** Precise boundaries, masked and partial copies, legal classifications, staff access, retention and harms, and other category candidates.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..051 (**51 decisions**). Earlier D-ORG-051 OPEN alternatives are superseded historical discussion.
- **OPEN:** D-ORG-052 — whether identity-verification documents should be the first baseline highly sensitive personal-data category.
- **DEFERRED:** Detailed category taxonomy, severity thresholds, legal reporting duties, MVP, technology, coding and prompts.


## D-ORG-052 — Identity-verification documents as first baseline highly sensitive category (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes the preceding D-ORG-052 OPEN options retained as historical analysis.
- **Founder approval (verbatim):** «أوافق على D-ORG-052: مستندات إثبات الهوية والبيانات التعريفية الخاصة بالمستندات تُعد فئة أساسية من البيانات الشخصية شديدة الحساسية في LAFTA، مع ترك حدود الفئة التفصيلية والنسخ الجزئية وسياسات الوصول والاحتفاظ مفتوحة. وثّق القرار ونكمل.»
- **Confirmed decision:** Identity-verification documents and their document-specific identifying details are the **first baseline category** of highly sensitive personal information in LAFTA.
- **Rationale (analysis, not founder-quoted):** Such evidence can enable identity impersonation and significant harms if exposed; a baseline categorization creates predictable handling and risk assessment.
- **Explicit limits:** Exact document types, field boundaries, partial/masked copies, and access and retention policies remain **OPEN**. This decision does not require all organizations or users to upload identity documents, does not automatically include a plain name alone, and does not itself confirm a breach, grave harm or high-risk reopening. D-ORG-050 still requires serious evidence-supported risk and possible grave harm; D-ORG-047 still requires independent approval for high-risk reopening.
- **Dependencies:** D-ORG-027, D-ORG-044..051. Distinguish classification from identity verification, access permission, retention and breach assessment.
- **Feature Registry:** SEC-IDENTITY-DOC-BASELINE — CONFIRMED as category principle; MVP OPEN; detailed document fields/access/retention OPEN.
- **OPEN:** D-ORG-053 — how masked, redacted or partial identity-document copies should be classified and when the baseline sensitivity may be reduced (if ever); plus exact identity document types, document identifiers, visibility controls, retention, deletion, legal requirements.
- **External reference for comparison, not binding:** NIST SP 800-63A-4 addresses identity evidence, attribute minimization and privacy risk; this does not define LAFTA's detailed category list.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..052 (**52 decisions**). Older D-ORG-052 OPEN text is historical, superseded by explicit approval above.
- **OPEN:** D-ORG-053 — classification of partially masked/redacted identity documentation.
- **DEFERRED:** Data-field taxonomy, privacy/retention/access policies, legal reporting decisions, MVP, stack, code and implementation prompts.


## D-ORG-053 — Classification of masked or partial identity-document copies (FINAL APPROVAL — 2026-11-07)
- **Status: CONFIRMED.** Supersedes the D-ORG-053 OPEN framing in earlier checkpoints.
- **Founder approval (verbatim):** «أوافق على D-ORG-053: النسخ الجزئية أو المحجوبة من مستندات الهوية تحتفظ بتصنيف الحساسية المرتفع افتراضيًا، ويجوز إعادة تقييم تصنيف النسخة المحددة بواسطة شخص مخوّل وفق البيانات المتبقية وإمكانية إعادة التعرف والسياق، مع توثيق المبررات ودون تغيير تصنيف النسخة الأصلية. وثّق القرار ونكمل.»
- **Confirmed:** Partially masked/redacted identity-document copies remain **highly sensitive by default**. A specifically authorized person may assess reducing the classification of the **particular copy** after assessing residual exposed data, re-identification/linkage potential and context; the justification must be recorded. Reclassifying a derivative **must not** reclassify its original source document.
- **Rationale (analysis, not founder-quoted):** Redaction does not necessarily remove linkability or identity harm; a documented copy-specific review offers proportionate handling without relaxing protection on source evidence.
- **User/security consequences:** A masked copy is not presumed anonymous; copy-level classification is independent from source classification and does not by itself authorize wider access. Existing case-level access limits (D-ORG-027, D-ORG-040) and independent risk/reopening conditions (D-ORG-047, D-ORG-050) still apply.
- **NOT APPROVED:** Which role can downgrade a copy, whether that action itself needs independent approval, exact sufficiency criteria for masking, access controls, retention, deletion, UI, legal classifications and automated processing.
- **Feature Registry:** `SEC-IDENTITY-REDACTION-CLASSIFICATION` — CONFIRMED *principle only*; MVP OPEN.
- **OPEN D-ORG-054:** Who may authorize a reduction of a particular redacted-copy classification, and what safeguard is needed to prevent self-serving or conflicted downgrades?
- **Reference (nonbinding):** NIST SP 800-63A-4 provides context on identity proofing and collecting only evidence necessary for the stated purpose; it does not prescribe LAFTA's downgrade approval process.

## LATEST AUTHORITATIVE CHECKPOINT — 2026-11-07
- **CONFIRMED:** D-ORG-001..053 (**53 decisions**). Historical OPEN references to D-ORG-053 are superseded.
- **OPEN:** D-ORG-054 — authorization model for reducing a masked/redacted copy's sensitivity classification.
- **DEFERRED:** Specific identity-document fields and masked-copy risk thresholds; data-access, retention and deletion rules; broader data taxonomy; legal reporting; MVP, stack and implementation.


---

# Discovery Expansion 6.0 — PROPOSED ONLY (not approvals)

**This is a proposal addendum.** All proposed decisions are catalogued in `LAFTA_PROPOSED_DECISIONS_PACK.md`. See `LAFTA_FEATURE_REGISTRY_PROPOSED.md`, `LAFTA_OPEN_QUESTIONS.md`, `LAFTA_ROADMAP_PROPOSED.md` and `LAFTA_SOURCE_REVIEW.md`. No D-ORG-054 or later decision has been confirmed.

- Total proposed candidate decisions: **86**.
- Approval next: Founder explicit review of a curated decision batch, beginning with MVP target market and D-ORG-054 privacy controls.


---

## D-COST-001 — Zero Additional Cost for Development (2026-11-09)

- **Status:** CONFIRMED — founder explicitly replied «ايوه ده اهم واحد» to the previously presented Zero Additional Cost for Development proposal on 2026-11-09.
- **Decision:** No new paid API, no paid third-party SaaS subscription, prefer free/open-source learning references and tools; use local no-paid-API AI/OCR with per-organization usage limits and duplicate-image protection; keep functions requiring paid services disabled until explicit founder approval and provide local/free/manual fallbacks where feasible.
- **Rationale:** Founder is starting with zero additional tool/service budget and wants to prevent unpredictable credit usage, especially repeated invoice scans; product workflows should still work without AI provider payments.
- **Implementation constraints:** Do not activate billing or hidden metered fallbacks. Do not copy code from public repositories without license review. Preserve human verification before financial posting, tenant isolation and established V1 domain scope.
- **Scope clarification:** Initial development/testing/prelaunch; not a promise of zero operating expenses for real production traffic.
- **OPEN:** Exact OCR quota (20 was an example, not a decision), quota counting/refund/reset rules, selected local OCR engine/hardware/accuracy, future payment/SMS/hosting arrangements.
- **Detail:** `LAFTA_ZERO_ADDITIONAL_COST_POLICY.md` (this approved decision's canonical companion).
- **Relationship:** 53 previously confirmed D-ORG decisions remain unchanged, D-ORG-054 is still OPEN; this is one additional, separate confirmed cost-policy decision.

---

## D-COST-002 — OCR quota accounting policy (2026-11-09)

**Date:** 2026-11-09  
**Status:** CONFIRMED — explicitly approved by founder  
**Parent policy:** D-COST-001 — Zero Additional Cost for Development  
**Source:** Founder approval of the assistant's five-rule proposal immediately following the 2026-11-09 review.

### Approved business rules

1. Re-uploading the **same document within the same organization** must not consume a new OCR quota unit; retrieve its prior result, subject to the current user's authorization.
2. A **completed OCR reading** consumes exactly **one** quota unit for the organization, even when fields are incomplete and human correction is required. Completion here means the reading engine executed and returned a processable result; it does **not** mean the extracted values are necessarily correct or that accounting posting has occurred.
3. When the OCR **engine fails technically**, is unavailable, or cannot execute, **do not consume** a quota unit. If reserved early, release/refund the reservation automatically and idempotently.
4. **Manual data entry** does not consume OCR quota.
5. A single unique document or retry must never consume twice because of concurrent requests or retries; enforce server-side atomic accounting.

### Guardrails / rationale

- Quota is tracked per organization, not per individual employee. This is consistent with the founder-approved per-company policy, but exact package allocations remain open.
- An employee must not access another branch's restricted document or another organization's cached result via the duplicate detector; never use global shared OCR result visibility.
- OCR output must be reviewed and confirmed by a human before posting an accounting expense.
- Keep default paid services OFF per D-COST-001; no paid OCR or AI fallback without express approval.
- Distinguish a **technical failure** (no charge) from a **completed but low-quality extraction** (one charge, with manual correction).

### Explicitly NOT approved

- Specific quota amounts: 20 was only an example. Existing 30 / 50 / 300 / 2000 are provisional values, not accepted pricing tiers.
- Calendar-month vs subscription-anniversary reset; carryovers; daily cap; quota when user cancels a document; refunds for a completed but wholly unusable OCR result — all remain OPEN QUESTION.
- Selecting or installing another OCR engine, additional hardware, or any paid service.

### Implementation checkpoints for Claude (not evidence of completion)

- Compare actual behavior with these rules in `src/modules/plans/service.ts` and `src/modules/ai/documents.ts` and related migrations/tests. Do not rewrite already working functionality.
- Test: repeat upload 50x, concurrent duplicates, different orgs/branches, engine crash, unavailable binary, partially extracted document, manual mode, retry after timeout, no double accounting/posting.
- Record test evidence and attach the implementation commit; a confirmed business policy does not prove that it has been implemented.

### Implementation status (code)

- Implemented in `src/modules/ai/documents.ts`, `src/modules/plans/service.ts` and migration `0015_ocr_quota_accounting.sql`; tests in `tests/ocr-quota-accounting.test.ts` (rules 1–5) and `tests/zero-cost-reading.test.ts`. Evidence: `docs/reports/2026-11-09/LAFTA_OCR_QUOTA_D-COST-002_TEST_EVIDENCE.md`.
- Same bytes in a branch the person cannot open: the local engine reads again for them (no result is shared across branches), and the reading is not charged because the company already used a unit for those bytes.

---

## D-COST-003 — OCR quota renewal and no carryover (2026-11-09)

**Date:** 2026-11-09
**Status:** CONFIRMED — explicitly approved by founder
**Related:** D-COST-001 (zero additional development cost), D-COST-002 (OCR quota counting)
**Source:** Founder's explicit approval: «أوافق على قرار تجديد حصة OCR في LAFTA: التجديد أول كل شهر ميلادي، وعدم ترحيل الحصة غير المستخدمة. سجّل القرار كـ CONFIRMED، لكن لا تعتمد أرقام الحصص الحالية.»

### Approved business rules
1. The organization's OCR monthly allowance renews at the **start of each calendar month** (the 1st), not on its individual subscription anniversary.
2. **Unused units expire** when the next calendar month starts; they are **not carried forward**.
3. Quota remains **per organization** under D-COST-002; failed engine executions and duplicates are governed by that decision and do not newly consume an allowance.
4. This decision **does not approve** any specific package allocation. The existing `30 / 50 / 300 / 2000` values are **provisional** and must remain labeled as such.

### Rationale
- A single consistent monthly accounting period is simpler to explain, display and reconcile across multiple businesses and their employees.
- No carryover avoids accumulating liability/complex balance calculations while LAFTA is in its early phase.

### Implementation clarifications NOT YET APPROVED (OPEN QUESTIONS)
- Which timezone defines the calendar boundary across organizations (e.g., local organization timezone vs a common platform timezone).
- Handling an OCR operation/reservation started just before midnight on the last day of a month and completed in the next month; precise month attribution and concurrency behavior.
- Package unit counts, daily caps, refund when user deletes a document, and completed-but-unusable reading remain open.
- Any production change must first compare against current code and test behavior; do not infer deployment or tests from this decision file.

### Minimal acceptance scenarios
- Usage on November 30 does not reduce December's allowance after December 1 boundary.
- November's unused units do not increase December's allowance.
- Two organizations are governed by the same defined *calendar-month rule*, subject to the still-open timezone interpretation.
- No double charge or leaked branch/tenant data across month boundary; D-COST-002 remains intact.
- UI displays the current accounting period, consumption and remaining units without implying provisional tier counts are founder-approved.

### Implementation status (code)

- Before: the month line was `date_trunc('month', now())` in the database server's time zone (UTC on the test server, unspecified in production); no carry-over already; the screen showed no period.
- Now (`src/modules/plans/service.ts`, `usage()`): units are counted from the 1st 00:00 to the next 1st 00:00 in the company's own time zone, or in `LAFTA_OCR_PERIOD_TIMEZONE` for every company when it is set (the time zone choice is still OPEN, so it is a setting). A reading belongs to the month its reservation started. The plan screen shows the period, units used and units left, and labels the amount as provisional.
- Tests: `tests/ocr-quota-renewal.test.ts`. Evidence: `docs/reports/2026-11-09/LAFTA_OCR_RENEWAL_D-COST-003_TEST_EVIDENCE.md`.

---

## D-UX-ADAPT-001 — Adaptive Organization Dashboard (Founder approval 2026-11-09)
- **Status:** CONFIRMED (concept / information architecture, NOT final visuals).
- **Founder approval:** «اه» ردًا على السؤال: «توافق إن لوحة الشركة تتكيّف تلقائيًا مع نشاط الشركة والأنظمة المفعّلة ودور المستخدم، مع إمكانية تخصيصها لاحقًا؟»؛ كان سياق السؤال يشمل الفرع المختار ونطاق صلاحياته.
- **Decision:** The organization dashboard adapts its content and priority to the organization's primary/secondary activities, enabled digital products, the viewer's effective permissions and role, and the branch scope they are authorized to access. Future dashboard customization is an accepted direction; no specific customization mechanism is approved yet.
- **Rationale:** A shop owner, branch manager, cashier and accountant need different first actions and metrics; a single flat navigation/product-card layout puts irrelevant work ahead of daily operations.
- **Preserves:** Organization overview + independent product workspaces (D-ORG-003); multi-product organizations, primary/secondary activities, optional branches; D-COST-001 and deny-overrides-allow permissions.
- **Constraints:** Activity is relevance context, never an authorization or automatic product activation. Do not expose unauthorized data in widgets, summaries, search or quick actions. Do not silently disable an existing product or drop access.
- **Not approved:** Final visual UI; widget sets, widget prioritization algorithm and personalization model; dashboard drag-and-drop; pricing, financial/legal rules; launching or removing any product.
- **Verification:** Demonstrate retail owner, single-branch manager, cashier, accountant, two-org user, zero-branch org, active/inactive products, optional secondary activity, mobile RTL and API authorization.
- **Open:** Q-UX-03 final design; product activation policy Q-UX-01; operator dashboard Q-UX-02; offline Q-UX-04; scope of eventual user customization.

- **ID check (2026-11-09):** `D-UX-ADAPT-001` was not used anywhere in the repository before this entry, so the suggested ID is kept as is.
- **Relationship:** builds on D-UX-001 (one company dashboard plus a separate workspace per product) and D-ORG-002 (one primary and many secondary activities). It replaces neither.
- **Implementation status (code):** see `src/modules/dashboard/adaptive.ts`, `src/app/app/page.tsx`, tests `tests/adaptive-dashboard.test.ts`, evidence `docs/reports/2026-11-09/LAFTA_ADAPTIVE_DASHBOARD_REPORT.md`.

---

## D-REPORT-SCOPE-001 — Analytics and reports follow the viewer's branches (2026-11-10)

**Date:** 2026-11-10
**Status:** CONFIRMED — given by the founder as an approved product decision
**Related:** D-ORG-016 / D-ORG-017 (individual exceptions; an explicit deny wins), D-UX-ADAPT-001 (no unauthorized data in widgets or summaries), D-COST-001 (summaries are written locally by fixed rules)
**Source:** Founder's instruction of 2026-11-10: «قرار منتج معتمد (CONFIRMED) D-REPORT-SCOPE-001: أي مستخدم يشوف التحليلات والتقارير الخاصة بالفروع اللي عنده صلاحية عليها فقط. صلاحية فرع واحد = بيانات الفرع ده فقط. صلاحية عدة فروع = بيانات الفروع المسموحة فقط. reports.view على مستوى الشركة كلها = إجمالي الشركة. ممنوع عرض أرقام الشركة كلها لمجرد وجود reports.view على فرع واحد.»

### Approved business rules
1. A person sees analytics and reports only for the branches where they hold `reports.view`.
2. `reports.view` in one branch = that branch's data only.
3. `reports.view` in several branches = those branches' data only.
4. `reports.view` for the whole company = the company total.
5. Holding `reports.view` in one branch never shows whole-company numbers.

### Instructions given with the decision
- Fix at the data source (queries and services), not by hiding numbers on the screen.
- A number or record whose branch cannot be proven is not shown to a branch-limited person; it is recorded as BLOCKED rather than split between branches by an invented rule.
- Individual exceptions apply, and a deny wins over an allow.
- No data of another company, and no saved summary of a wider scope than the reader's.
- The dashboard design is not changed.

### Implementation status (code)
- **Before:** `analyticsReport` only asked for `reports.view` in any branch and every query read the whole company. `latestNote` returned the newest saved summary to anyone with `reports.view` in one branch; `analytics_notes` recorded no scope.
- **Now (`src/modules/analytics/service.ts`):** `reportScope()` reads the member's `reports.view` branches after exceptions (`branchesFor`). Every query filters on the branch the record itself carries: journal entries (`journal_entries.branch_id`), bookings, invoices, sales orders, cashier sales (session → register → branch) and delivered online orders (through the order's sales order, which records the shipping branch). The report says what it covers (`scope`) and what it withheld (`withheld`). The scope comes from the permission only; no request field can widen it.
- **Saved summaries:** migration `0025_analytics_note_scope.sql` adds `analytics_notes.branch_scope` (NULL = whole company; otherwise the sorted branch list). Notes written before the migration keep NULL and count as whole-company, so only company-wide viewers read them. A summary is written from the writer's own scoped numbers, saved with that scope, and returned only to a reader whose scope is exactly the same. If the writer's access changes while the summary is being written, nothing is saved. A database trigger refuses a scope that is not a sorted list of the same company's branches.
- **Deny wins:** a company-wide `reports.view` with a deny in one branch becomes "the other branches" (limited scope, no company total). A company-wide deny leaves nothing, even with an allow in a branch.
- **Unchanged because already correct:** the financial reports in `src/modules/reports/service.ts` (trial balance, income statement, balance sheet, receivables) require company-wide `reports.view`, so a branch-limited person gets no financial report at all. The dashboard's month card is shown only for company-wide `reports.view`.
- **Tests:** `tests/report-branch-scope.test.ts` on real PostgreSQL (owner, one branch, branch manager, several branches, deny exception, no permission, another company; service, API route handlers and the rendered analytics screen). Evidence: `docs/reports/2026-11-10/LAFTA_REPORT_SCOPE_D-REPORT-SCOPE-001_TEST_EVIDENCE.md`.

### BLOCKED for branch-limited viewers (scope cannot be proven from the records)
| Figure | Why | What a branch-limited person gets | To unblock |
|---|---|---|---|
| New customers per month | `customers` are company records with no branch | Nothing (`null`, shown as «—») | Q-REPORT-01 |
| Leads by source | `crm_leads` carry no branch | Nothing (`null`, «مش متاح على مستوى الفرع») | Q-REPORT-01 |
| Revenue and expenses in journal entries without a branch (manual entries posted without one, any other entry with `branch_id` NULL) | The entry does not say which branch it belongs to | Left out of their totals; the screen says so | Q-REPORT-02 |

Company-wide viewers still see all three inside the company total.

### Not approved / still open
- How company-level records (customers, leads, entries without a branch) should be attributed to branches, if at all (Q-REPORT-01, Q-REPORT-02).
- Whether a person with several branches should also read a summary written for only some of them (Q-REPORT-03; today: exact same scope only).
- Branch-level financial statements (Q-REPORT-04; today: company-wide permission only).

- **ID check (2026-11-10):** `D-REPORT-SCOPE-001` was not used anywhere in the repository before this entry.

---

## Implementation checkpoint — platform audit (2026-11-10)

**No new product decision is recorded here.** This checkpoint lists how existing CONFIRMED decisions were applied where the code did not follow them, and the careful defaults taken where no decision exists. All earlier decisions are unchanged.

### Existing decisions applied

| Decision | What the code did | What it does now |
|---|---|---|
| D-COST-001 | "Test" on a saved WhatsApp or Paymob account called the provider with no approval | No call to a paid provider without its service in `LAFTA_PAID_SERVICES` (`payments` added for payment providers). `tests/zero-cost-default.test.ts`, `docs/LAFTA_ZERO_COST_AUDIT.md` |
| D-ORG-021 (constrained permission administration) | Giving a role skipped the rules that giving one permission follows: an admin could give himself or anyone the accountant role | A role is given only by someone who holds each of its permissions in that place; sensitive ones need `org.manage`; nobody adds a role to themselves |
| D-ORG-022 (protect the final access administrator) | An admin could suspend the owner | Suspending someone who manages the company needs `org.manage`; the last active owner cannot be suspended |
| D-ORG-018 (explicit scope, no implicit inheritance) and D-REPORT-SCOPE-001 | Inventory value and quantities, reorder alerts, payroll, fixed assets, production orders, supplier dues, the customer timeline, online orders and dashboard alerts answered for the whole company to a person with the permission in one branch | Each is filtered in the query by the branches where the person holds the permission (`branchFilter` in `src/server/kernel/access.ts`) |

### Careful defaults taken (NOT decisions; each has an open question)

| Topic | Default in the code | Open question |
|---|---|---|
| Payroll for a person limited to some branches | A payroll run covers the whole company, so reading, changing and paying a run need `payroll.manage` company-wide; a branch-limited person sees only their branches' employees | Q-PAY-01 |
| Online orders | They belong to the branch the store ships from; `store.view` elsewhere shows none | Q-STORE-01 |
| Who may list customers | Anyone doing customer-facing work (booking, CRM, cashier, sales, invoices, payments, store) | Q-CRM-01 |
| Cancelling a booking that already has an invoice | Still allowed, nothing is reversed | Q-BOOK-01 |

Evidence: `docs/reports/2026-11-10/LAFTA_PLATFORM_AUDIT_AND_STATUS.md`, `tests/access-holes.test.ts`, `tests/denied-pages.test.tsx`.

---

## Founder direction checkpoint — 2026-11-11

Source: the founder's written direction of 2026-11-11 (decision checkpoint and task). IDs below were checked against this file and the rest of the repository and were not in use. All earlier decisions are unchanged.

### CONFIRMED

| ID | Decision | Rationale | Implementation status |
|---|---|---|---|
| D-FIX-P1-001 | Fix the three P1 integrity/security problems: notifications and task assignment must follow effective permissions; a public visitor must not be able to hold a store's stock with fake orders; an expense, an asset purchase and a stock transfer must not be applied twice. | They were recorded as open by the audit of 2026-11-10 and stand between the platform and an internal pilot. | WORKING, `tests/p1-integrity.test.ts` |
| D-BOOK-GUARD-001 | A booking that already has an invoice is protected from unsafe cancellation. The accounting treatment (void, reversal, refund, tax) is **not** decided and must not be invented. | A cancelled booking with a live invoice leaves the books inconsistent. | WORKING: direct cancel / no-show is refused (service, API, database trigger); nothing is reversed. Q-BOOK-01 stays OPEN |
| D-PLATFORM-CONSOLE-001 | LAFTA gets a platform-owner/operator console of its own, separate from the company dashboard, with a safe local demo sign-in. | The founder runs the platform and needs to see it as a whole. | WORKING as a first, read-only version (`/platform`), `tests/platform-operator.test.tsx`. What it may do beyond reading stays OPEN (Q-UX-02) |
| D-COST-001 (restated) | No chargeable service and no real payment of any kind. | Unchanged. | Enforced; see `docs/LAFTA_ZERO_COST_AUDIT.md` |

### DEFERRED by the founder

- G-01 to G-04: the first real customer and market, the first commercial product and the MVP. The founder will enter them later, after reviewing the platform. Demo companies are allowed; no real-user launch.
- Hosting, custom domain, card payments, WhatsApp, real email, SMS, pricing, collecting money, production.

### PROPOSED operational defaults (built as the careful reading; NOT business approvals)

| Area | What the code does | Stays open |
|---|---|---|
| Notifications and tasks | Recipients, readers and assignees are checked against effective access (company, product, branch, individual deny). A notification already sent is hidden while the member lacks the permission it was sent for and shows again if it returns. A task whose assignee lost the right to work there is flagged for reassignment; it is never moved by itself. | Automatic transfer of task ownership; redacting history. |
| Public store orders | Reservation still happens when the order is placed (unchanged behaviour), but orders nobody confirmed are bounded under one lock per store: 5 per phone, 40 per store, and together at most 50% of an item's stock on hand; plus rate ceilings per store and per public form that do not depend on the visitor's address. The numbers are security defaults. | When stock is reserved, for how long an unconfirmed order may hold it, and the numbers themselves (Q-STORE-02). |
| Idempotency | One effect per idempotency key for expenses, asset purchases and stock transfers (`operation_keys`, written in the same transaction). Requests without a key are separate operations and are never guessed to be duplicates. | — |
| Returns | Draft, review and approval work; posting and refunds stay locked in the service and by a database trigger until a recorded founder and accountant approval. No approval is recorded. | The policy itself (Q-ERP-01, Q-ERP-07). |
| Payroll per branch | A payroll run needs `payroll.manage` company-wide; the branch-manager role has no payroll permission; a branch-limited payroll person sees only their branches' employees. No salary is split between branches. | Allocation, visibility of branch pay, payroll tax (Q-PAY-01). |
| Store with several branches | One store ships from one warehouse; every stock effect is checked against that warehouse's branch; the warehouse cannot change while orders are open; nothing is taken from another branch. | Automatic branch choice, split fulfilment, inter-branch transfer (Q-STORE-01). |
| Custom roles | The six system roles plus individual allow/deny exceptions. | A role editor and the role catalogue (Q-ROLE-01), DEFERRED. |
| Platform operator console | Read-only; counts and company metadata; its own authorization (`platform_operators`, written only by the database owner); every view audited; no impersonation, no company actions, no billing. | Support access to a company's data, destructive actions, billing (Q-UX-02): denied by default. |

## Founder direction checkpoint — 2026-11-11 (site entry, showcase, first run)

Source: the founder's written task and decision checkpoint of 2026-11-11 for LAFTA Studio and onboarding (`LAFTA_STUDIO_HANDOFF/DECISION_CHECKPOINT.md`). IDs below were checked against this file and the rest of the repository and were not in use. All earlier decisions are unchanged. Nothing proposed here was turned into a confirmed decision.

### CONFIRMED (experience requirements)

| ID | Decision | Rationale | Implementation status |
|---|---|---|---|
| D-SITE-ENTRY-001 | The customer's way in is the existing LAFTA Studio website, which leads to the platform's own sign-up, a business-first first run, and the company dashboard the person is allowed to see. No second marketing page is built inside the platform. | One door for visitors; the platform keeps its one sign-up. | WORKING locally: the site links to `/signup?activity=…` and `/login` through `NEXT_PUBLIC_PLATFORM_URL` (laftastudio branch `feat/real-screens-showcase-20261111`). The platform accepts the activity as a preselection only (`src/app/signup/page.tsx`). No public address exists (hosting DEFERRED) |
| D-SITE-SHOWCASE-001 | The site must show real, cleaned screenshots of the demo dashboard, concrete step-by-step examples for different kinds of company, and plain, non-technical guidance, so a visitor understands the product before signing up. No invented screens, competitors' screens, real companies' numbers, made-up testimonials or unproven results. | A visitor should understand by looking. | WORKING in the site branch: 50 screenshots from `lafta_acceptance_demo` (made-up data, emails and phones masked), three journeys of four steps, and a real screenshot on each of the ten system pages, each labelled as from a demo with its date. The site's drawn previews stay for what is planned and are labelled as illustrations |
| D-SITE-MOTION-001 | Motion on the site is light, accessible and there to explain, and keeps LAFTA's own identity (paper, ink, the dot, the pen). No parallax, autoplay, endless loops or scroll-jacking; reduced motion is respected. | Motion should help reading, not compete with it. | WORKING in the site branch: the pen and the dot as before, plus one addition (a screenshot is put down like a sheet when it comes into view); nothing moves with `prefers-reduced-motion`. The addition needs the founder's approval (Q-SITE-01) |
| D-COST-001 (restated) | No paid service, payment, hosting, domain or trial for this work. "Subscribe" means creating an account in a non-commercial local trial. | Unchanged. | Enforced: no new dependency, host or outside call in either repository; `tests/zero-cost-default.test.ts` passes |

### PROPOSED (built as a careful first version; NOT approved designs)

| Area | What was built | Stays open |
|---|---|---|
| First-run guide | The company's owner (`org.manage`) sees up to three optional steps on the dashboard: choose the systems, add the first item or service (by the company's activity), add the first employee (or a branch when there is none). Each step is a link to a screen that already existed. It can be closed for good (a cookie per company, in that browser) and leaves by itself when the first item/service and a second member exist. It adds no permission, switches no product, and is never shown to invited members (`src/modules/dashboard/onboarding.ts`, `tests/onboarding.test.tsx`). | The steps, their wording and where "closed" is remembered (Q-ONB-01) |
| Sign-up | The main activity must be chosen (no default), a `?activity=` link preselects it, and a line under it names the systems that will come first on the dashboard for that activity, saying all systems stay available and the person chooses. Sign-in and sign-up say how an invited employee gets in, and link back to the site when `LAFTA_SITE_URL` is set. | Which activity fits which system (Q-UX-07, unchanged) |
| Systems page | A "مناسب لنشاطك" mark beside the systems that fit the company's activities. A hint only: nothing is switched. | Q-UX-01, Q-UX-07 (unchanged) |
| The site's showcase | On the platform site (laftastudio `main`, Arabic and English): a real-screenshot section on the front page in place of the drawn dashboard, «شغّال النهارده» on every system page, a four-step example on the shop and salon activity pages, and a new `/start` page. Sign-up links appear only when the platform's address is configured; otherwise the early-access button stays. | Final visual design, copy and placement (Q-SITE-01); the corrected marketing claims and the plans section (Q-SITE-02); the remaining planned copy (Q-SITE-03) |

### DEFERRED by the founder (unchanged)

G-01 to G-04, pricing and plans, card payments, WhatsApp, SMS, real email, hosting, domain, trials, production.

## Founder direction checkpoint — 2026-11-11 (solo owner, ERP workspace, systems catalog)

Source: the founder's checkpoint "Owner-operated ERP/POS & usable back-office UX" of 2026-11-11, with a screenshot of `/app/erp/pos` for a company owner who could not sell. IDs below were checked against this file and the rest of the repository and were not in use. All earlier decisions are unchanged; nothing proposed here was turned into a confirmed decision.

### CONFIRMED

| ID | Decision | Rationale | Implementation status |
|---|---|---|---|
| D-POS-OWNER-001 | An owner who holds the effective permission to sell runs the point of sale with their own account. No second user, cashier account or invited employee is needed. A register or shift or stock place may still be required where it protects stock and the books, but never a fictitious worker. The real actor is recorded. | A one-person shop must be able to sell. | WORKING: `setupPointOfSale()` (`src/modules/pos/service.ts`), the cashier page, `tests/solo-owner.test.ts`, browser acceptance `scripts/browser/solo-owner.mjs` (40 checks passed locally on 2026-11-12). Root cause of the block is in the architecture note |
| D-POS-NOCRM-001 | Selling through the ERP and the cashier never needs the CRM product. A walk-in sale has no customer; naming one is optional and makes no CRM lead and no marketing enrolment. | Selling is not customer-relationship management. | WORKING: a sale's customer is optional (as before); a customer can be recorded at the counter by whoever sells (`CUSTOMER_WRITERS`), with CRM and bookings off; tested, including "CRM switched on later: one customer, no lead" |
| D-ERP-SCOPE-001 | The ERP is one operational workspace for the approved core workflows: items, stock, purchases and suppliers, sales and the cashier, internal accounting and reports. This approves no new tax or accounting policy, no official tax invoicing, and not every imaginable ERP feature. | One place to run the shop. | WORKING as one grouped workspace over the existing routes. Accounting, tax, returns and payroll policies are unchanged and still await the accountant (Q-ERP-01, Q-ERP-07, Q-PAY-01, Q-BOOK-01) |
| D-SYSTEMS-CATALOG-001 | Right after a company is created its owner sees the complete catalog of LAFTA systems with truthful states (available, needs setup, partial, planned, locked). Seeing is not activating: paid or unfinished systems never become active by themselves. After the owner chooses, daily navigation shows only the systems that are on and that the person may open. The owner can return to the catalog; employees see only their authorised systems. | Discovery without clutter. | WORKING: `src/modules/products/catalog.ts`, `/app/settings/systems` (first screen after sign-up with `?welcome=1`), «استكشف الأنظمة» in the menu, tests in `tests/solo-owner.test.ts`. What "skip" should leave on is PROPOSED (Q-SYS-01). **Amended 2026-11-14 by UX-ONBOARD-01 and UX-VIS-01 (below; recorded again 2026-11-17):** the systems (Booking and the ERP) are chosen on the sign-up form, sign-up lands on `/app`, and «أنظمة الشركة» shows only what can be chosen; deferred, paid and planned systems are not shown. The text of this row is kept as the original decision. |
| D-UX-BACKOFFICE-001 | Operational dashboards and the ERP are practical, intuitive and professional, and need not copy the site's illustrative paper-and-ink treatment: task-first hierarchy, sensible density, mobile and RTL usability, useful empty states. | The back office is a tool. | WORKING as an improved working UI: neutral surfaces, grouped ERP sections instead of a sideways tab row, the four-question ERP overview, clear first steps. NOT a final visual approval (Q-UX-03 stays OPEN) |
| D-DELIVERY-001 | Finished work is committed, preserved and pushed as safe feature branches or pull requests when repository and deployment settings allow; no unsafe direct deployment, no bypass of GitHub protections, no paid resource. | Work must not be lost or shipped by accident. | Followed: see the handoff for branches, commits and what was and was not pushed |
| D-COST-001 (restated) | No external charging, paid API or service, or unintended hosted preview. Recording a cash sale locally is not payment processing. | Unchanged. | Enforced; `tests/zero-cost-default.test.ts` passes; no new dependency or outside call |

### PROPOSED implementation choices (built as the careful reading; NOT business policy)

| Area | What the code does | Stays open |
|---|---|---|
| The first place of a company with no branch | A sale must leave a real stock place, and a warehouse belongs to a branch. A company that signed up without a branch gets its one place when the owner sets the point of sale up: the owner types the place's name, and it is recorded as the company's first branch with the first warehouse and the register, in one transaction. Nothing else is created (no member, stock, price, cash or entry). It counts against the plan like any branch. | Whether a stock place should exist without a branch (Q-POS-01) |
| Words | "نقطة البيع" for the register (a till), never "كاشير" for it; the person who sells is whoever is signed in. | Final names (Q-UX-08, unchanged) |
| A customer at the counter | Whoever may sell, take a sales order, manage bookings or manage CRM may record a customer (name, optional phone). Before, only `booking.manage` could, so a company without bookings could not name a customer on a receipt. | Whether a cashier should be limited to choosing existing customers (Q-POS-02) |
| After a sale | The page goes straight to the internal receipt, with «بيع جديد» beside «اطبع». | — |
| ERP sections | The same twelve routes and permissions under five headings (selling and the cashier; items and stock; purchases and suppliers; accounts and treasury; reports), as a side list on wide screens and one menu on narrow ones. | The grouping and names (Q-UX-03) |
| Catalog: first choice | At sign-up the systems that fit the activity are ticked as a suggestion; the owner saves a choice (others are switched off, data kept) or explicitly keeps everything on. A company's choice is recorded as one row per product. Companies that existed before are untouched. | Should a new company start with nothing on until the owner chooses? Does the plan decide? (Q-SYS-01, Q-UX-01) |
| Catalog: what is not selectable | Card and wallet payment, WhatsApp, real email and AI reading are shown as "locked: paid service", from the server's cost policy; custom roles, e-invoicing and offline selling are shown as "planned". None can be ticked. | The list itself (Q-SYS-02) |
| Back-office look | Neutral grey surfaces and white cards inside the company app only; the brand stays in the wordmark and the highlighter accent. Public pages keep the paper look. | Final design (Q-UX-03) |

### Unchanged boundaries

Invoice tax and VAT rules, returns posting, payroll, forced approvals, credit and refund policies stay as previously approved and await the accountant. No launch to real customers, paid subscriptions, production hosting, domain work or external payment gateways.

## Founder direction checkpoint — 2026-11-13 (two systems; the rest deferred)

Sources: the founder's task "LAFTA — Active Product Consolidation & Visual Identity" of 2026-11-13, the checkpoint document `LAFTA_TWO_SYSTEMS_DELIVERY_CHECKPOINT_2026-11-13` (not in the repository), and four answers the founder gave the same day. The checkpoint names D-REORG-001, D-REORG-002 and D-REORG-003. Their text is neither in this repository nor on the working machine, so it is recorded as UNKNOWN (Q-SCOPE-04) and nothing was built from it. The IDs below were checked against this file and the rest of the repository and were not in use.

### CONFIRMED

| ID | Decision | Rationale | Implementation status |
|---|---|---|---|
| D-SCOPE-001 | The platform's active product is two systems, **Booking** and the **ERP**, with the shared core: accounts, companies, branches, roles and permissions, tenant isolation, audit, notifications, search and customers. Everything else is Draft/Deferred. Its code, tables, data, research and history are kept; nothing is deleted. | Reach a clean, stable `main` with two working systems. | WORKING as a code default (`DEFAULT_OFFERED` in `products/activation.ts`). Tests: `tests/two-systems.test.ts`. Browser check: `scripts/browser/two-systems.mjs`. |
| D-SCOPE-002 | Deferred: CRM, operations, the online store, the website and customer portal, the LAFTA directory and the analytics workspace. A shared «العملاء» page serves Booking and the ERP. «المصروفات وقراءة الفواتير» is part of the ERP. The customer portal is deferred with the website. | Founder answer, 2026-11-13. | WORKING. `/app/customers`; `/app/erp/expenses`; the deferred list is in `docs/drafts/DEFERRED_PRODUCTS.md`. |
| D-SCOPE-003 | One list of offered systems in the code, which an environment variable can override (`LAFTA_ACTIVE_PRODUCTS`). A deferred system is closed on the server for every company: screens, forms, API and public pages. It is never shown as working. | Founder answer, 2026-11-13. It reuses the product switch of D-UX-001 / PR #29, which is already tested. | WORKING. `docs/architecture/LAFTA_ARCHITECTURE_PLATFORM_OFFER.md`. |
| D-SCOPE-004 | O-015 (whoever creates a manual journal entry may not approve it) stays as it is. How a solo owner proceeds is an open question. | Founder answer, 2026-11-13. It is not changed unilaterally. | Unchanged. Q-ACC-01. |
| D-SCOPE-005 | A feature is marked Working only with evidence from the code and the right tests. Merging into `main` is not evidence of release readiness. Public pages do not promise features that are not built (for example offline selling or mixed payments). | Founder task, 2026-11-13. | Applied in the feature registry and the reports. The public site's content is part of the visual identity work (D-DESIGN-001). |
| D-DESIGN-001 | A new visual identity for the official site and the dashboard, from two reference images: right-to-left first; lime green, charcoal black, white and cream backgrounds; strong type; rounded cards and buttons; responsive; loading, empty, error and success states; accessibility. | Founder task, 2026-11-13. | The images were received later on 2026-11-13 (D-REORG-003). The work is on its own branch and PR. |

### PROPOSED implementation choices (built as the careful reading; NOT business policy)

| Area | What the code does | Stays open |
|---|---|---|
| Giving a role while a product is closed | A grantor must hold each permission of a role in that place (D-ORG-021). A closed product takes its permissions from everyone, so an owner could not give the receptionist role, which includes `crm.*` and `ops.*`. This was already true on `main` for a company that switched CRM off. The check now counts what the grantor would hold with every product on (`Access.held`, `requireToGive`), denies included. What the person receives stays closed while the product is closed. | — (a fix that keeps D-ORG-021) |
| Search | Whoever may read the customer list (`CUSTOMER_READERS`, the same rule as the list) finds customers. The result links to CRM when CRM is open for them, and to `/app/customers?q=` otherwise. Leads, tasks and store orders follow their own permissions as before. | Q-CRM-01, Q-CUST-02 |
| Store products (Q-STORE-03) | Publishing or withdrawing a store product needs `store.manage` in the shipping branch, like the rest of the store. Before, any branch was enough. This is a security fix, made although the store is deferred. | — |
| A company created while products are deferred | Its saved choice writes rows only for offered products. A deferred product that comes back opens for it, as for any company that never switched it off. | Q-SCOPE-03 |
| Old addresses | `/app/analytics/documents` redirects to `/app/erp/expenses` (`next.config.ts`), so old links keep working. | — |
| Tests | The suite runs with every product offered (`vitest.config.ts`), so the deferred code keeps its tests. `tests/two-systems.test.ts` checks the default. | — |

### Unchanged boundaries

Returns posting, invoice tax and VAT, posting rules, credit and refund policies, plans and prices, and every paid service (D-COST-001) are as before. G-01 to G-04 stay DEFERRED. No production, hosting, domain or real payment.

## Founder decision checkpoint — 2026-11-13 (reorganization: D-REORG-001 to D-REORG-003)

Source: `LAFTA_REORG_DECISION_CHECKPOINT_2026-11-13.md`, which the founder gave on 2026-11-13 together with the two visual references. A copy is in `docs/reports/2026-11-13/LAFTA_REORG_DECISION_CHECKPOINT_2026-11-13.md`. It was written before the two-systems task of the same day and is recorded here as given (append-only). The IDs were checked against this file and the rest of the repository and were not in use; the two-systems checkpoint above had recorded them as UNKNOWN (Q-SCOPE-04, now closed).

### CONFIRMED

| ID | Decision | Not approved by it | Status in the code |
|---|---|---|---|
| D-REORG-001 | Continue LAFTA in the same GitHub repository, on a new dedicated branch for the Booking + ERP reorganization, never directly on `main`. Inspect and assess what exists before deciding what to reuse, refactor, replace or rewrite. | A specific branch name, code changes, a PR, a merge, a removal, a data migration (all by this decision alone). | Followed. The audit and the Phase 1 review came first. The work is on `revamp/two-systems-20261113` from `main` (`a70c3d9`). The proposed name `revamp/booking-erp-v2` was not used: the later task named the branches. |
| D-REORG-002 | Near-term active work: (1) Booking and (2) the ERP (accounting and inventory), with the minimal shared foundations they need (organization, identity, branch access, customers, permissions). Other capabilities keep their code, notes, designs and proposals, labelled DRAFT / DEFERRED for active development. Do not delete, disable or move shared code before a dependency and behaviour review. | The exact MVP, deleting other products, a new production scope. It is a work priority, not a cancellation of the long-term vision. | Followed, with D-SCOPE-001..003 (the later task of the same day). The dependency map was made first (`LAFTA_PHASE1_BOOKING_ERP_REVIEW.md` §6). Nothing was deleted or moved. Deferred products are closed reversibly (`LAFTA_ACTIVE_PRODUCTS`). The shared parts the two systems need (customers, expenses) stay open. See Q-REORG-01. |
| D-REORG-003 | The two founder-supplied visual references (the Arabic RTL LAFTA dashboard and the LAFTA homepage) are the common design direction for the website, the dashboard and the Booking and ERP screens: RTL-first Arabic, bright lime highlights, charcoal text and controls, warm white and cream surfaces, rounded cards and buttons, clear type, spacious layouts. | Exact colour codes, typefaces, component geometry, full responsive behaviour, and the correctness of the illustrative numbers and flows in the pictures. | D-DESIGN-001 is no longer blocked. The design system is built as PROPOSED tokens (Q-DESIGN-02). The illustrative numbers in the pictures (including the currency) are never used as data. |

### Relationship to the earlier V1 direction

`LAFTA_PROJECT_CONTEXT_FULL_V1.md` records an earlier founder direction that the whole general business platform is in V1. D-REORG-002 and D-SCOPE-001 make Booking and the ERP the active work. The earlier text is kept as history and is not overwritten; how the two relate is Q-REORG-01.

## Implementation checkpoint — 2026-11-13 (design system, first version)

Built on `design/visual-identity-20261113` after D-REORG-003 and D-DESIGN-001. The direction is CONFIRMED; every choice below is PROPOSED and open to screen-by-screen approval (Q-DESIGN-02, Q-DESIGN-03). No permission, rule, figure or data changed.

| Area | What the code does | Stays open |
|---|---|---|
| Tokens | Lime `#D4F04A` only as a background behind dark text, charcoal `#1C1C1A`, cream page `#F7F5EF`, white cards with 18px corners, 12px controls, Readex Pro 400–700 (`src/app/design-system.css`, `docs/design/LAFTA_DESIGN_SYSTEM.md`). | Q-DESIGN-02 |
| Side menu | Logo, the company card (the whole card opens the company list when the person has several), the branch, the dashboard, Booking, the ERP with its five sections listed in the menu itself, customers, then the systems catalog and settings. Notifications moved to the top bar. | Q-DESIGN-03 |
| ERP pages | The page names its section («البيع والكاشير») and shows that section's pages as pills that wrap. The side list inside the ERP and its phone menu are gone; the side menu (a drawer on phones) carries the sections. Same links and permissions (`visibleLinks`). | Q-DESIGN-03 |
| Top bar | Search with an icon, the bell, the first quick action as a dark button with the others in its menu, and the person's menu (account, notifications, sign out). | Q-DESIGN-03 |
| Dashboard | Figures as cards with icons, quick actions as big buttons (the first one lime), the first-run steps with numbered lime circles, and a card listing items at or below their reorder level. The card uses the same service, permission and branch scope as the existing count (`reorderAlerts`, `inventory.view`). While the first-run steps show, the heading reads «ابدأ شغلك في لفتة بسهولة». | Q-DESIGN-03 |
| States | A loading skeleton for every company page (`app/app/loading.tsx`), the error card, empty boxes, and success and error messages with icons. | — |
| Icons | Drawn for LAFTA (`src/app/app/shell/icons.tsx`), no library and no third-party artwork. | — |
| Not taken from the pictures | Their numbers, names and currency (ر.س); the barcode scanner and laptop photo; a «recent activity» list (there is no such feature, and it is not added). | — |

## Implementation checkpoint — 2026-11-13 evening (dark appearance, side menu, sideways scroll)

Built on `design/sidebar-darkmode-20261113` after the founder's request of the same evening. PROPOSED, like the rest of the design system (Q-DESIGN-02, Q-DESIGN-04). No permission, rule, figure, API or migration changed.

| Area | What the code does | Stays open |
|---|---|---|
| Dark appearance | Its own token values (`src/app/design-system.css`, `docs/design/LAFTA_DESIGN_SYSTEM.md`), chosen in the top bar or on the signed-out pages. The first visit follows the device; the choice is kept in the browser only and applied before paint (`src/app/theme.tsx`). Companies' public pages, printing and receipts stay light. | Q-DESIGN-02 |
| Side menu | Identity, a list that scrolls on its own, and a foot with the catalog, settings and the account. Collapses to icons on wide screens; a drawer on phones. Same links and permissions. | Q-DESIGN-03 |
| Sideways scroll | Two causes fixed. The hidden checkbox that opens the phone menu sat past the window's edge in RTL (+17px at 768px). A file field's natural width pushed the expenses page sideways at 320px (+43px). Checked on 16 pages at 1440, 768, 390 and 320px (about 400% zoom), in both appearances. | — |
| Logo | The approved logo pack has not reached the working machine; the drawn mark stays in one place until it does. | Q-DESIGN-04 |

## Implementation checkpoint — 2026-11-13, late evening (approved logo, page scrollbar, workspace)

Built on `design/logo-scrollbar-20261113` on top of the dark-appearance branch. No permission, rule, figure, API or migration changed.

| Area | What the code does | Stays open |
|---|---|---|
| Logo | The founder's pack V2, from its transparent PNGs (the traced SVGs are not used): light and dark horizontal logos, the mark in the collapsed menu, the pack's favicons and app icon. One component (`shell/brand.tsx`); the drawn mark and the Aref Ruqaa font are removed. | — (Q-DESIGN-04 closed) |
| Page scrollbar | The window's own scrollbar styled in both appearances (12px, charcoal-grey thumb, hover and dragged states), boxes that scroll on their own in the same colours, the side menu kept lighter. Firefox gets the standard thin scrollbar in the same colours. Never hidden. | Q-DESIGN-02 (values) |
| Workspace | Old archives and handoffs moved to `D:\Projects\_archive\lafta-2026-11-13\` (outside every repository), with exact duplicates and generated files deleted. The list and reasons are in the archive's README and in this branch's report. | `platform-verify` worktree kept (only copy of a demo-accounts file) |

## Founder direction — 2026-11-14 (the simple shop; checkpoint V5)

Source: the founder's own test of a new ERP company («نوفلوكس») and the checkpoint file `LAFTA_ERP_SIMPLE_SALE_AND_PRODUCT_VISIBILITY_CURRENT_V5.md` (V5 replaces V4 and earlier). Only what the founder CONFIRMED is listed as a decision; what is PROPOSED or OPEN is in `LAFTA_OPEN_QUESTIONS.md`.

| ID | Status | Decision |
|---|---|---|
| ERP-UX-SALE-2026-11-14 | CONFIRMED (goal) | A shop owner sells as daily work, not as accounting: items, quantities, customer, confirm; a printable invoice; correct stock and books behind it. The screen layout is not approved by this. |
| ERP-PAY-2026-11-14 | CONFIRMED | A sale may be paid now or on credit. Issuing an invoice is not receiving money. An unpaid invoice stays an issued invoice. |
| ERP-PAY-PARTIAL-2026-11-14 | CONFIRMED | Partial payment: each collection is its own record linked to the invoice; paid and remaining are computed from them. |
| ERP-CUSTOMER-CREDIT-2026-11-14 | CONFIRMED | A credit or partly paid invoice links to an identified customer. Which fields identify one is OPEN (Q-ERP-BAL-04). |
| ERP-BALANCES-2026-11-14 | CONFIRMED (need) | The owner sees «فلوس لينا» and «فلوس علينا», apart from what was actually collected or paid. Labels, scope and placement are PROPOSED (Q-ERP-BAL-01..03). |
| PRODUCT-VISIBILITY-ERP-2026-11-14 | CONFIRMED | A company that chose the ERP only sees no Booking menu, widget, notification or route; the server refuses too. The product can be added later. |
| UX-ONBOARD-01, UX-VIS-01 | CONFIRMED (result) | The owner chooses their systems once, at sign-up, and goes straight to work. Deferred, paid and planned systems and internal notes are not shown in the ordinary customer screens. **This replaces the part of D-SYSTEMS-CATALOG-001 that showed every system with its state**; the rest of it stays (only `org.manage` chooses; nothing unavailable is selectable; employees get no catalog). The earlier «business first, then product» order is reconciled, not overwritten: the activity is still asked first and only suggests. |
| UX-POS-01 | CONFIRMED (expectation) | «بيع» starts selling: a small shop does not build a point of sale first. Branch, stock place, till and shift stay in the data. |
| UX-ITEM-01, UX-ITEM-COST-01 | CONFIRMED | Adding an item asks for the basics; purchase price and sale price are both there; an expected difference is shown and never called net profit. Costing method is unchanged (average cost from receipts and counts). |
| ERP-TAX-STATUS-2026-11-14 | CONFIRMED (need) | No 14% is assumed. A company is not registered for VAT, registered, or not answered yet. Not registered charges no VAT and issues no document claiming it; it is not a zero rate or an exemption. The legal detail is OPEN (Q-TAX-01). |
| ERP-CATALOG-IMPORT-01 | CONFIRMED (capability) | Items can be brought from an old system's file (XLSX, CSV) at the start and later. Formats beyond these and the import's semantics are PROPOSED. |
| CLEAN-DEMO-01 | CONFIRMED (request) | Clear test accounts and their data from the local test environment, after naming the database, a backup, and keeping a working operator. What is not surely a test record is shown for review, not deleted. |

## Implementation checkpoint — 2026-11-14 (the simple shop, phase 1)

Built on `feat/erp-simple-shop-20261114`, on top of `design/final-polish-20261113`. Migration `0028_simple_shop.sql`. Not merged, not deployed.

| Area | What the code does | Stays open |
|---|---|---|
| Sign-up | The form asks «هتشتغل على إيه؟» with the offered systems only (ERP, Booking); the activity ticks a suggestion. The choice is saved in the sign-up transaction (`modules/onboarding/first-run.ts`): a row per offered product, audited. The owner lands on `/app`. A client that sends no choice gets the old behaviour. | Q-ONB-01 |
| ERP-only company | Booking is off through the existing product switch: its permissions are removed on the server, so pages, actions and the API refuse. The dashboard no longer lists switched-off systems; the catalog link left the side menu; the settings page «أنظمة الشركة» lists only what can be chosen. | — |
| First sale | A company that chose the ERP gets its first branch («الفرع الرئيسي» when none was named), «المخزن الرئيسي» and one till («الكاشير») at sign-up. No stock, money or staff is created. The shift still opens with the cash in the drawer (one field, default 0). | Whether a shift should open by itself (Q-POS-SHIFT-01) |
| VAT status | `organizations.vat_status` (`unknown`, `not_registered`, `registered`). One rule (`modules/tax/status.ts`) where a sale's tax is fixed (cashier, sales order, booking): unknown refuses, not registered carries no tax, registered uses the item's rate. Lines keep the rate and tax they were issued with. The owner answers one question on the selling page or in the company settings (audited). Every company starts as `unknown`, the ones that existed before the migration too (corrected 2026-11-14 on the founder's review). Purchases are untouched. The deferred online store is not wired to the rule. | Q-TAX-01, Q-TAX-02 |
| Items | The form shows name, purchase price (reference, `items.ref_cost`), sale price, and the quantity the shop has now; unit, code, reorder level, decimals, kind and (registered only) tax are folded. Price fields start empty. A quantity is recorded as opening stock by the existing count («رصيد أول المدة») at the purchase price, with its entry; it is refused without a price. The list shows «فرق السعر المتوقع». | Q-ITEM-COST-01 |
| Menus | Menus that open from a button close on a choice, a click outside, Escape and a page change (`shell/pop-closer.tsx`). | — |
| Sign-in | «اعمل حساب جديد» and «نسيت كلمة السر» are buttons. | — |

## Founder review of phase 1 — 2026-11-14 (checkpoint V6)

Source: the founder's own run of phase 1 on the local server with the company «Navalux», and checkpoint V6 (it replaces V5). Phases 2 and 3 and the catalog import are NOT started, on the founder's word.

| ID | Kind | What the code does now | Stays open |
|---|---|---|---|
| ERP-REV-01 | Bug | The guide's title follows the number of steps shown («أول خطوتين», «أول ٣ خطوات»). The third step was the systems choice, which sign-up now records. | — |
| ERP-REV-02 | Style | `.split > .pop > summary { border-radius: 12px 0 0 12px }`. | — |
| ERP-REV-03 | UX | A company with one branch has no branch chooser. With several, the list says «كل الفروع (إجمالي الشركة)» and «… بس». Permissions unchanged. | — |
| ERP-REV-04 | Style | A clear gap between cards and sections in a workspace. | Q-DESIGN-02 |
| ERP-REV-05 | Bug | Number fields select their content on entry, so typing replaces it (no «025»). The drawer field starts empty and must be answered; 0 is a valid answer. | — |
| ERP-REV-06 | Copy | «كام جنيه موجود في درج الكاشير قبل أول بيعة؟ … لو الدرج فاضي اكتب 0», with one line on what opening a shift is. The shift's logic is unchanged. | Q-POS-SHIFT-01 |
| ERP-REV-07 | UX | The stock page shows the value at cost, the value at today's sale prices, and the difference, labelled an estimate and «مش صافي ربح». | Q-STOCK-EST-01 |
| ERP-REV-08 | UX | The sale form starts with one item line; «إضافة صنف آخر» adds up to 12; an extra line can be removed; the total shows while choosing. | — |
| ERP-REV-09 | UX | The customer is the first part of the sale form, with «عميل جديد» beside it; a sale with no customer stays possible. | Customer search by typing (the list is a plain list) |
| ERP-REV-10 | UX | The receipt shows the customer's name at the start of the line and the phone at its end. Logo and PDF: phase 2. | Phase 2 |
| ERP-REV-11 | UX | «عرض سعر» left the dashboard's main buttons (it follows the daily actions). «بيع على الكاشير» is now «بيع جديد». | — |
| ERP-REV-12 | UX | «المبيعات» opens on «المبيعات اللي تمت»: cashier sales and invoiced orders, with date, customer, total, paid state and the document link. Quotes and orders are folded below, with a line saying a quote is not a sale. No data or route removed. | — |
| ERP-REV-13 | Assessment only | Not built. See Q-PURCHASE-SIMPLE-01. | Q-PURCHASE-SIMPLE-01 |
| ERP-REV-14 | Bug | A workspace's title, section pills and «needs a permission» word are read from the address in the browser (`shell/workspace-frame.tsx`). They were computed in a layout, which is not drawn again between its pages, so the treasury kept the purchases title. The list of «what is not available here» is no longer shown in the daily screens. | — |
| ERP-REV-15 | UX | A low-stock warning comes only from a level the owner set (`setReorderLevel`, audited); with none, the page says so and offers to set one. | Default level: none, on purpose |
| VAT status of old companies | Correction | Every company starts as `unknown`, the ones that existed before migration 0028 too. Documents that carry tax do not prove a registration. Issued documents are untouched. | Q-TAX-02 |
| CLEAN-DEMO-01 | Done (local) | After a backup of each database (`D:\Projects\_archive\db-backups\*-before-cleanup-2026-11-14.dump`): every company and account removed from `lafta_acceptance_demo` (36 companies, 58 accounts), `lafta_acceptance_solo` (13, 29) and `lafta_demo_shop` (1, 6); from `lafta`, the login-check company and «Navalux» with their 2 accounts. Kept: both platform operators, every table and migration record, and in `lafta` the two companies of 2026-11-07 (not surely test data). Not touched: `lafta_acceptance_erp` (the founder's review data), `lafta_test` and the upgrade databases (the suite recreates them). Browser checks now run on their own database (`lafta_acceptance_checks`). The demo is rebuilt on demand with `npm run acceptance:setup`. | The two 2026-11-07 companies in `lafta`; the three check companies in `lafta_acceptance_erp` |

## Independent test of phase 1 — 2026-11-14 (after checkpoint V6)

Source: the founder's message relaying the independent tester's report. The cash-sale journey passed; phase 1 was NOT accepted because of one confirmed accounting defect. Phases 2 and 3 and the import are still not started.

| ID | Kind | What the code does now | Stays open |
|---|---|---|---|
| ERP-FIX-OPENING-01 | Accounting defect, fixed | Opening stock is no longer a stock count. `addOpeningStock` posts **Dr المخزون (1301) / Cr أرصدة افتتاحية (3102, equity)**, with its own movement kind (`opening_stock`) and audit record (`stock.opening`). Nothing reaches the income statement until the goods are sold. Tested scenario: 5 units at 12.50 (62.50), one sold for 23 cash, not VAT-registered: receipt and treasury 23, stock left 50, net profit 10.50 (was 73), balance sheet 73 = 62.50 opening balances + 10.50 profit of the period. Migration 0029 adds account 3102 to every company. A real count still posts to «فروقات الجرد» (5103). The stock page has «رصيد أول المدة» apart from «الجرد»; an opening balance is recorded once per item and stock place. | Q-OPENING-ENTRY-01 (what the equity balance finally becomes; earlier entries) |
| ERP-FIX-DIGITS-01 | Bug, fixed | Arabic and Persian digits and the Arabic decimal mark typed in a number field become the same Latin number as they are typed or pasted (`src/app/form-manners.tsx`), and the server reads them the same way (`latinNumber`, `formNumber`, `poundsToPiasters`, `formQty`). An empty or meaningless amount is refused with a message; it no longer becomes 0. | — |
| ERP-FIX-COPY-01 | Copy, fixed | A company with no Booking reads nothing about bookings on its dashboard, customers, settings, company, team (the roles «استقبال» and «مقدّم خدمة» are not offered) and integrations pages. Required-field and range messages of the browser are in Arabic on every form. The empty items page no longer offers an import that does not exist. | — |

### Sign-up limit and browser checks (2026-11-14)

Review asked by the founder; no production policy was changed.

- **What the limit is** (`src/server/kernel/rate-limit.ts`, `LIMITS.signupIp`): 5 new accounts per client address per clock hour (a fixed window that starts on the hour, not 60 minutes after the first sign-up). The address is the first entry of `x-forwarded-for` (or the header named by `LAFTA_CLIENT_IP_HEADER`). It is not per account and not per company. Counters are rows of `rate_limit_counters` in the database the app is connected to, so each database counts on its own and several app servers share one count. The number 5 is an engineering default written with the other limits; no recorded product decision set it.
- **Why the browser checks stopped**: every run comes from the same local address, and the journey signed up two companies per run.
- **What changed (development and tests only)**: the journey signs up once per run (that part checks sign-up itself). Its second company is prepared by `scripts/browser/check-company.ts`, a developer's command that calls the same functions sign-up calls, needs database credentials, and refuses every database except `lafta_acceptance_checks…`. New setting, for the check script only: `CHECKS_DATABASE_URL` (the app role's URL of that database); without it the journey signs up twice as before. The app has no new route, no new environment setting and no switch that turns a limit off; no counter is read, changed or deleted.
- **Still enforced**: `tests/rate-limits.test.ts` posts to the real sign-up route and gets 429 after the fifth account from one address.
- Open: Q-RATE-01.

### Number fields: typed as text (2026-11-14, second independent test of phase 1)

| ID | Kind | What the code does now | Stays open |
|---|---|---|---|
| ERP-FIX-DIGITS-02 | Bug (High), fixed | «١٢٫٥٠» typed key by key in the purchase price became 50. Cause: the fields were browser number fields. Such a field reads an unfinished «12.» as an empty value, and the first fix changed the value between key presses, which emptied it. (Turning the field into text only while typing does not hold either: React puts a field's `type` back after each change.) Now every amount and quantity field (63 of them) is a text field marked `data-number`, with a numeric keypad. The text is kept exactly while typing; Arabic and Persian digits and the Arabic decimal mark show as Latin ones; a letter or a second decimal mark is not taken; a paste must be one whole number or it is refused as a whole with a message. The field's own `min`, `max` and `step` are applied by `numberProblem` (`src/app/app/shell/digits.ts`) with the rules of a number field, so no amount or quantity rule changed and nothing is rounded: a third decimal in an amount, or a fraction in a whole-number field, stops the form with an Arabic message. The server's checks are unchanged. | — |
| ERP-FIX-DIGITS-03 | Bug (High + Medium), fixed | Third independent test: the text fields dropped what they did not like, so «-2» in the cashier's discount became a discount of 2, «12.3.4» became 12.34 and «12abc» became 12. Now nothing typed or pasted is ever removed: only Arabic and Persian digits and the Arabic decimal mark are shown in Latin (one character for one). A minus where the field's minimum is 0, a letter, a second decimal mark or a comma stays in the field, is named at once in Arabic, marks the field, and stops the form (button, Enter and a form sent by code). «12.» is unfinished, not wrong. Typing and pasting share one rule (`numberProblem`); a paste is only rewritten when it is one whole number with grouping marks. The server no longer reads a comma as a decimal mark («1,250» is refused, never 1.25). No amount, quantity, tax or accounting rule changed. | — |

## ERP phase 2 — 2026-11-14

Source: the founder's explicit go-ahead of 2026-11-14 and the phase 2 package (kickoff, permissions and approvals V2, collection and allocation V9 which replaces V1 to V8, operational policies, the specification and its decisions map). Base: phase 1 at commit `7400a71`, accepted after the independent tests. Branch `feat/erp-phase2-20261114`, its own worktree and test database. No merge and no deployment.

### Confirmed by the founder (recorded here from the package; not all built)

| ID | Decision |
|---|---|
| P2-KICKOFF-2026-11-14 | Phase 2 starts, in slices: A invoice on credit and partial payment, B collections and allocation, C customer purchase credit, D permissions and one-off manager approval, E voids, returns and corrections, F customer discount, branding, print and PDF. |
| P2-PERM-01 / P2-PERM-02 | Selling on credit and collecting money are separate rights, each given and taken back on its own. One «grant both» control is a shortcut over two separate grants. |
| P2-APPROVAL-01 | A cashier without the right may ask a manager for one approval of one exact operation, from the manager's own account; nothing is posted before it; the draft is kept. |
| PH2-COL-ALLOC-01/02, PH2-COL-DUE-FALLBACK-03 | A receipt is suggested against the invoices due first, then issued first; an invoice with no due date uses its issue date for that order; the person may change the split before confirming. |
| PH2-COL-OVERPAY-04, -CREDIT-USE-05, -PARTIAL-06, -NO-CASHOUT-07, -PERM-08 | An excess is kept as purchase credit only if the customer agrees then; it is suggested on a later sale, used in whole or in part after an explicit confirmation, by someone who may collect; no routine cash-out. |
| PH2-INV-ADJUST-09, P2-OP-03 | Issued documents are never edited or deleted; a linked reversal, return or correction, approved by a manager; a return reduces the debt first; refund rights the law gives are not replaced by store credit. |
| P2-OP-01 | No VAT is assumed; the internal document is never called an official e-invoice. Legal treatment is a release gate, to be reviewed by a qualified accountant. |
| P2-OP-02 | A manager's approval while the internet is down counts only on a trusted branch-local server; otherwise the operation waits. Not built; nothing pretends it is. |
| LOCAL-BRANCH-INDEPENDENCE-2026-11-14 | Each branch must keep its core work going without the internet or the other branches, and reconcile later. A requirement; the design is open and nothing of it is built. |

### Slice A — a cashier sale on credit, with or without a first payment (built)

| ID | What the code does |
|---|---|
| P2-A-01 | A cashier sale may be «آجل»: the whole sale is owed by a named customer. It stays one cashier sale (stock out, cost and revenue once, in its own entry: Dr العملاء 1201 / Cr المبيعات 4102, VAT when the company charges it, Dr التكلفة / Cr المخزون). No parallel system: the debt is a row of `invoices` (`pos_sale_id`, optional `due_date`) that posts no entry of its own, so revenue is recognized once. |
| P2-A-02 | What is paid with the sale is a payment record of its own (`payments`, Dr الصندوق or البنك / Cr العملاء), never part of the sale. Example: sold 1000, received 300: invoice 1000, payment 300, the customer owes 700, the till holds 300. A first payment that covers the sale is refused: that is a cash sale. |
| P2-A-03 | A new permission `sale.credit`, separate from `payment.collect`. The sale checks each on the server: credit without `sale.credit` is refused; a first payment without `payment.collect` is refused and nothing is recorded; a plain cash sale needs neither. Owner and admin hold `sale.credit` by their role; a cashier gets it from the owner, person by person. |
| P2-A-04 | The receipt's fixed copy says «آجل», what was received with the sale, what was left and the due date; the page shows what is owed now. The sales list and the shift say what was sold on credit; the drawer expects cash sales plus cash payments taken at the till. |
| P2-A-05 | One idempotency key covers the sale, its invoice and its first payment: a retry returns the first sale; the same key with other terms is refused. |
| P2-A-06 | A return of a sale on credit is refused until slice E (it must reduce the debt before any money goes back). Cash sales return as before. |

Dependency notes (the package allows a reorder with a written reason): a saved draft in the database belongs to slice D, where an approval must bind to an exact draft revision; in slice A a refused sale goes back to the form with everything the seller chose, as in phase 1. The screen that collects later payments across invoices is slice B; the payment service already takes a later payment of one invoice.

### Slice B — collecting from a customer, split over their invoices (built)

| ID | What the code does |
|---|---|
| P2-B-01 | «التحصيل من العملاء» (`/app/erp/collections`, for whoever holds `payment.collect`): customers who owe, what each owes invoice by invoice, and one form for one payment. |
| P2-B-02 | One receipt (`receipts`, number REC-…) is the one record of the money. Its split is rows of the existing `payments` table that carry its id (one per invoice). It posts ONE entry for its amount: Dr الصندوق or البنك / Cr العملاء. Collecting is never revenue. A receipt can be inserted and read only; it is never edited or deleted. |
| P2-B-03 | The split is suggested as CONFIRMED (PH2-COL-ALLOC-02, PH2-COL-DUE-FALLBACK-03): due first; no due date counts from the issue date; equal due dates by the earlier issue date. The last tie-break (invoice number, then id, in plain character order) is a technical detail, PROPOSED. The person may change every part before confirming; the receipt keeps the suggestion next to what was confirmed and says when they differ (audit `receipt.record`). |
| P2-B-04 | The server holds: only this customer's open invoices in this company; no invoice above what it is owed; the split equal to the amount; `payment.collect` in the invoices' branch; one receipt per idempotency key. Invoices are locked in a fixed order, so two people collecting the same debt at once cannot both succeed. |
| P2-B-05 | Cash may be put in an open till shift (the drawer then expects it) or kept as the shop's cash. |
| P2-B-06 | A receipt covers one branch's invoices; a customer who owes in two branches is collected in each (V9 open question 5 stays open). An amount above everything owed is refused: keeping an excess needs the customer's agreement (slice C). |

### Slice C — a customer's purchase credit (built)

| ID | What the code does |
|---|---|
| P2-C-01 | When a payment is above everything the customer owes, the collections form names the excess and puts it on no invoice. It is kept as purchase credit only when «العميل موافق» is ticked for that amount (PH2-COL-CREDIT-NO-CASHOUT-07); the receipt keeps the words agreed to, who recorded it and when. Without the agreement the excess is not taken: the receipt is for what is owed. Credit is kept only once every invoice of the customer in that branch is paid by that receipt, and never without a debt being paid (it is not a deposit box). |
| P2-C-02 | Kept credit is a liability, account «رصيد مشتريات للعملاء» (2104), never income: Dr الصندوق 600 / Cr العملاء 500 / Cr 2104 100. Migration 0032 adds the account to every company. |
| P2-C-03 | On a later sale the cashier form shows the customer's credit and a suggestion; nothing is applied unless an amount is typed or the suggestion is pressed, then the sale is confirmed (PH2-COL-CREDIT-USE-05). Any part may be used (PH2-COL-CREDIT-PARTIAL-06): 40 of 100 on a sale of 100 takes 60 in cash and leaves 60. Entry: Dr الصندوق 60 + Dr 2104 40 / Cr المبيعات 100. On a sale on credit the credit is put on the new invoice (Dr 2104 / Cr العملاء), shown there as a settlement, not as money. No cash receipt is made for credit. |
| P2-C-04 | Using credit needs `payment.collect` (PH2-COL-CREDIT-PERM-08), checked on the server; `sale.credit` alone does not give it, and no third permission exists. |
| P2-C-05 | Every addition and use is one insert-only row (`customer_credit_moves`); the balance is their sum. A use locks the customer's credit, so two sales cannot spend it twice; the table itself refuses a balance below zero. No screen pays credit out in cash. |
| P2-C-06 | The till: a cash sale brings in its total less the credit used; a receipt put in a drawer counts with its whole amount, the part kept as credit included. The dashboard's «collected» counts money only. |

### Slice D — the two rights, and a manager's approval of one operation (built)

| ID | What the code does |
|---|---|
| P2-D-01 | A team member's page has «البيع بالآجل والتحصيل»: two boxes, one per right (`sale.credit`, `payment.collect`), and «فعّل الاتنين», which only ticks both. What is saved is two separate rights (`setSellingRights`): each is its own audited exception in the places the member sells; giving one never gives the other; taking one back leaves the other (P2-PERM-01, P2-PERM-02). |
| P2-D-02 | A cashier who lacks a right for a sale (selling on credit, taking the first payment, using a customer's purchase credit) sees what needs a manager; the form's «تأكيد البيع» gives way to «اطلب موافقة المدير». The sale is saved as a draft (`operation_drafts`) with a request (`approval_requests`). Nothing is posted by asking. The same for one payment on one invoice, from the sale's receipt page. |
| P2-D-03 | «موافقات المدير» (`/app/erp/approvals`): the manager reads who asked and exactly what (customer, items, total, money to take now, what will be owed, credit used, the rights needed) and approves or refuses with a reason, from their own account. No password or PIN is shared. The managers of that branch get a notification. |
| P2-D-04 | An approval is bound by a hash to the company, the branch, the requester, the draft, its revision, its exact content and its total. It is used once, by the requester, in one transaction with the operation; a retry returns the first result. It is void when it expired, when the draft or a price changed, or when the approver no longer holds the rights; then nothing is posted and the draft is still there. It gives no permission: the money functions receive it for that one call (`OneOffGrant`). |
| P2-D-05 | The cashier's own «طلباتي» on the till page: waiting, approved (run it), refused (with the reason), expired; a draft can be opened in the form again to change it, which cancels its request. |
| P2-D-06 | Offline: none. Every request, decision and run needs the server (fail closed). A trusted branch-local approval (P2-OP-02) is not built and not claimed. |

PROPOSED defaults chosen under the founder's delegation (S2-08), recorded as open questions: who may approve; 30 minutes to decide and 15 minutes to use.

### Slice E — a return of a sale that is still owed (built on the existing returns module)

The returns module already had: a return always linked to its original document, draft → review → approved (a manager, `return.approve`) → posted, no line returned twice, the condition of each item (sellable, damaged, to inspect), a refund as its own step and permission (`return.refund`), and posting closed until the platform records the approval of the company's return policy (founder and accountant). Slice E adds what was missing for a debt.

| ID | What the code does |
|---|---|
| P2-E-01 | A posted customer return first settles what is still owed on its invoice (a cashier sale on credit, or an invoiced order): Dr مردودات المبيعات (and VAT) / Cr العملاء for as much as is owed, and only the rest Cr مستحق للعملاء عن مرتجعات. Before, the whole value was "owed back", so an unpaid invoice could be refunded in cash while it stayed fully owed. Invoice 1000, paid 300, return 200: 500 owed, nothing refunded. Paid 900, return 200: the last 100 is settled and 100 is owed back. Paid in full, all returned: 1000 owed back. |
| P2-E-02 | The settlement is its own row on the invoice (`payments`, method `return`, no money) pointing at the return's entry. The invoice, its payments, the receipts and the sale's receipt are not edited; the return is a credit note linked to them. A sale on credit can be returned again (it was closed since slice A). |
| P2-E-03 | What is owed back is refunded by someone who may refund (as before), or kept as the customer's purchase credit ONLY with their agreement ticked for that amount (`creditReturnToCustomer`: Dr 2103 / Cr 2104, the consent stored). Never store credit by default, never both, never more than is owed back. |
| P2-E-04 | Stock comes back only for items a person marked sellable; damaged items settle the money but go to «تالف المرتجعات»; an item still «to inspect» blocks posting. A cashier, even with both selling rights, cannot approve, post or refund a return. |
| P2-E-05 | An unpaid sale returned in full is the cancellation of its invoice by a linked reversal: nothing is owed, nothing is refunded, the goods are back, and the invoice is still there with its credit note. |

Not built in this slice (recorded as open): reversing a wrong collection receipt; a cancellation of an invoice whose goods did not come back; a correction of an invoice's data with no goods returned; a refund to the original tender through a payment provider.

### Slice F — a customer's fixed discount, the shop's logo, print and PDF (built)

| ID | What the code does |
|---|---|
| P2-F-01 | A customer may have a fixed discount (`customers.discount_bp`), set on the customers page by whoever manages prices for the whole company (`price.manage`), audited with the old and new rate. It comes off every line of that customer's cashier sales, before tax, read from the customer's record on the server: the cashier does not choose it, cannot skip or change it, and needs no right for it. It adds to the seller's own discount (which still needs `discount.give`); the two together cannot exceed the line. Each line's share is the rate on the line's gross, rounded half up to the piaster. |
| P2-F-02 | A sale keeps the rate it was made with (`pos_sales.customer_discount_bp` and the receipt's fixed copy): changing a customer's discount later rewrites nothing. A sale on credit, a manager's approval (void if the rate changed after it) and a return all work on the amount after the discount. |
| P2-F-03 | The shop's logo: an optional PNG, JPEG or WebP up to 200 KB, set by the owner from the company settings, checked on the server by its bytes (no SVG), kept in the company's own row. It heads the cashier receipt, the invoice, the credit note and the collection receipt. Since the independent review (P2-R-05) each document keeps the logo version it was issued with; the shop's name is in the fixed copy. No outside storage and no outside call. |
| P2-F-04 | Print and PDF use what was already there: the print layout (the document alone, no menu or buttons) and the browser's own «Save as PDF» from «اطبع أو احفظ PDF». No library and no service were added. Every document still says it is internal and not an official tax e-invoice. |

## ERP phase 2 — fixes after the independent review of `24ac5b3` (2026-11-15)

The independent review (Codex) returned BLOCK with five findings and two missing paths. Each was reproduced or confirmed in code, given a test that fails without the fix, and fixed. What is CONFIRMED here is the founder's package and the review's requirements; every default chosen while building is PROPOSED and listed in the Open Questions. Legal and tax points stay release gates. Nothing here is offline, ETA, or a payment provider.

| ID | Finding | What the code does now |
|---|---|---|
| P2-R-03 | High, code review; reproduced by a test: an approved sale ran after two prices moved in opposite directions and left the total unchanged. | An approval is bound to every line as it was priced when the request was raised (`DraftSummary.priced`): item, quantity, unit price, the seller's discount, the customer's fixed discount, tax rate, tax and line total; plus the branch, the customer, the payment terms (the payload) and the rights it needs. The sale prices itself again when it runs and must come out line for line the same (`sell` returns `priced`); otherwise `approval_stale` and nothing is posted (one transaction). An approval raised before line details were kept is void. The manager's screen lists each line with its price, discounts and tax. |
| P2-R-02 | High, code review; reproduced by a test: a drawer holding 300 paid a 400 refund because the company's cash was 900; two refunds at once both passed. | A cash refund of a cashier sale needs an open shift on the till the sale was made at, and that drawer must hold the amount (`pos/drawer.ts`: `takeFromSaleDrawer`), checked in the same transaction with the shift locked. No open shift: `drawer_closed`. Less cash in the drawer: `drawer_short`. The company-wide check stays as well. The drawer's figure has one definition, shared with closing the shift. A refund by transfer is the other way; a separate cash safe outside the tills is not built (Q-P2-REFUND-SAFE-01). |
| P2-R-04 | Medium, reproduced in the browser by the reviewer: invoice 1000 with 700 received and 300 by credit notes said «المدفوع 1000 · اتدفعت بالكامل». | `invoices.paid` is everything that lowered the debt. Screens and print show it split (`invoiceSettlement`): money received (cash, card, transfer); settled from the customer's purchase credit; settled by credit notes (returns, corrections); and what is owed. A credit note is never called paid or collected. Rows of a reversed receipt do not count. |
| P2-R-05 | Medium, code review: the credit note page had no logo, and an old receipt showed today's logo. | Every logo version is kept (`company_logos`, insert-only). Each cashier sale, invoice, credit note, collection receipt and invoice correction records, when issued, the version it carried, or that it carried none (`logo_id`, `identity_kept`), written by the database from the company's current logo and unchangeable after (migration 0036). A credit note of a return is stamped when it is posted. An old document reprints with the logo of its day after the logo changes or is removed. A document issued before migration 0036 has no record: it shows today's logo and says so on the page and in print. No accounting entry is touched. |
| P2-R-06 | Missing path: reversing a wrong collection. | `reverseReceipt` (`collections/reversal.ts`, migration 0037): ONE linked reversal per receipt (number REV-…), by `receipt.reverse` (a right of its own; `payment.collect` does not give it; owner only by default, PROPOSED), with a reason of at least 5 characters, audited. Entry: Dr العملاء (what the receipt paid off) + Dr رصيد مشتريات للعملاء (what it kept as credit) / Cr the cash or bank it debited. Each invoice is owed that much again; the receipt's rows stay, marked undone (nothing negative is written); kept credit is taken back. Cash that went into a till comes back out of that drawer while its shift is open. REFUSED with the reason (`reversal_needs_review`), nothing changed: the till's shift is already closed and counted; the kept credit was since used; money was owed back on the invoice after the receipt (a return or a correction). Those go to the accountant as a manual entry with its own approval. |
| P2-R-01 | High: no way to cancel or correct an issued invoice when no goods come back (P2-08, PH2-INV-ADJUST-09). | `adjustInvoice` (`billing/adjustments.ts`, migration 0038): a linked credit note (number ICN-…) by `invoice.adjust` (owner only by default, PROPOSED), with a reason, audited; the invoice is never edited. The person says what happened to the goods. `not_delivered`: issued by mistake and the goods never left the shop; the whole invoice is cancelled and the goods go back on the shelf at the cost they left with (Dr المخزون / Cr تكلفة المبيعات). `value`: the amount was wrong and the goods stay with the customer; the invoice is reduced by an amount and stock and cost of sales are NOT touched. Both: Dr المبيعات + Dr ضريبة القيمة المضافة / Cr العملاء for what is still owed; what the customer already paid for the corrected part goes back in the same step: cash from the till's drawer (same drawer rule), transfer, or purchase credit with their consent. Part of an invoice that was settled from purchase credit goes back only as purchase credit. Once per request; a cancellation once per invoice. |
| P2-R-07 | Missing path: a saved draft of an ordinary sale. | `pos/drafts.ts` (migration 0039): «احفظها مسودة وكمّل بعدين» on the sale form and «مسوداتي» on the till page. Saving sells nothing: no stock moved or reserved, no number, no entry, no debt, no permission. The draft is its seller's own, in its branch; it continues on its till's next shift; each save carries its revision so two windows cannot overwrite each other; it is sold once by «تأكيد البيع», which prices and checks the sale again; a saved draft can never be put behind an approval request. Offered for 24 hours from the last save, at most 20 per seller (both PROPOSED); rows are kept, not purged. |

### What the corrections refuse (NOT COMPLETE, blocked in code with the reason)

- Correcting an invoice of a sales order or a booking (`adjust_not_supported`): only the invoice of a cashier sale on credit.
- The wrong customer on an invoice whose goods were delivered: it needs a new invoice that does not move stock, which does not exist.
- A correction and a return on the same sale (`adjust_has_returns`, `return_after_adjustment`): a sale with an open or posted return is not corrected, and a corrected invoice is not returned. Both take the same lock, so one always sees the other.
- A mistaken cash sale (no invoice): still only through a return.
- Reversing a receipt in the three cases above (`reversal_needs_review`).

### Accounting choices made while building (PROPOSED, for the accountant)

- A correction debits «مبيعات» directly, not «مردودات المبيعات»: nothing was returned; the sale or part of its value was an error.
- The tax of a `value` correction is the invoice's own tax in proportion to the amount (the last correction takes exactly what is left). An invoice whose lines carry different rates needs the accountant. No rate is assumed anywhere.
- A receipt reversal is dated the day it is made, not the receipt's day.

## ERP phase 2 — fix round 3, after the second independent review of `74556f9` (2026-11-15)

The second review blocked the branch on four defects. Each was reproduced on `74556f9` by a failing test before any change (the four runs are quoted in the hand-over report), then fixed at its cause. Nothing else in phase 2 was widened. Migration 0040 is additive.

| Id | Finding at `74556f9` (reproduced) | What the code does now |
|---|---|---|
| P2-R3-01 | High. Invoice 1000, 300 collected by card, another sale puts 300 cash in the drawer; cancelling with «cash» succeeded: the drawer paid 300 it never received and the card money stayed in the bank. | Money a correction gives back leaves the place it came into (`billing/adjustments.ts`, migration 0040). The amount is broken down by the invoice's own payment rows, newest first, and each part goes back by the way of its row: cash put in a till from the drawer of that same till (open shift, enough cash); a transfer by transfer, which a person makes at the bank and confirms (`transferSent`), recorded in the audit log, the platform moves no money; purchase credit as purchase credit. A part collected by card is REFUSED (`adjust_back_provider`): a card refund goes through the provider, which the platform does not call, and a bank entry is not a refund. Cash collected outside a till is REFUSED (`adjust_back_no_till`). Any refused part stops the whole correction: no entry, no stock, no debt, no drawer movement. Nobody picks another way (`adjust_back_original_only`), in the form or the service. The table `invoice_adjustment_refunds` (insert and read only) records each part against its payment row; its trigger refuses a row that turns one way of paying into another, gives back more than its payment brought in, belongs to another invoice, or takes cash from a till other than the one it entered. |
| P2-R3-02 | Medium. Invoice 1000, 300 collected, 200 by a credit note: the sales list said «مدفوع 500». | One wording for every list (`billing/settlement-words.ts`), from the figures the invoice and the receipt already show (`invoiceSettlements`): «اتقبض 300 · تسويات من غير فلوس 200 · باقي 500». The sum is never printed as «paid». «اتسدّدت» only when money alone settled the invoice; otherwise «اتسوّت بالكامل». Money a correction gave back, or left as purchase credit, is said too. The sales list (cashier sales and order invoices), the cashier's recent sales, the invoice and the receipt read the same function. |
| P2-R3-03 | Medium. A draft saved in branch A was confirmed on a shift of branch B by the same seller: the sale was made in B from B's stock. | `pos/drafts.ts` checks, in the service and before `sell()`, that the shift named is a shift of the till the draft was saved at, in the draft's branch (`draft_other_branch`, `draft_other_till`). Saving it again from another till is refused the same way. Nothing is sold, moved or posted on refusal. |
| P2-R3-04 | Medium. With 19 open drafts, saves arriving while another was still uncommitted each counted 19: 21 and more were kept. | A new draft counts and inserts under an advisory lock for this company and this seller, held to the end of the transaction: the second save waits and then sees the first one's row. Other sellers and other companies do not wait. What counts: the seller's open drafts not past their time; saving an existing draft again is not a new draft; a failed save leaves no row and no lock; saves carry no idempotency key. |

### Choices made in this round (PROPOSED, recorded, not founder decisions)

- The order in which payments are given back: newest first; on the same instant, purchase credit before money (Q-P2-BACK-ORDER-01).
- Keeping the amount as the customer's purchase credit, with their agreement recorded, stays available whatever way the money came in, because no money leaves a drawer or the bank. It is the only form other than the original way (Q-P2-BACK-CREDIT-01).
- A transfer back is recorded on the person's confirmation that they made it. The platform does not make or verify bank transfers (Q-P2-BACK-TRANSFER-01).
- A draft is sold at its own till, not only in its own branch (Q-P2-DRAFT-TILL-01).

### Left as it was, and said (not part of the four defects)

- The refund of a RETURN (`returns/service.ts refundReturn`) still lets the person choose cash or transfer whatever way the sale was paid; a cash refund is checked against the till's own drawer (round 2). The same rule as P2-R3-01 for returns is not built: it is the open provider gate Q-P2-REFUND-TENDER-01.
- A correction made before migration 0040 that gave money back has no parts; a further correction that gives money back on that invoice is refused (`adjust_needs_review`). Such rows exist only in the local checks databases.
- Card refunds through a provider, a cash safe outside the tills, offline approval, branch sync, ETA and tax certification remain separate production gates.

## ERP phase 2 — fix round 4: a return's refund follows the same rule (founder direction of 2026-11-15, after the round 3 report)

The round 3 report said that the refund of a RETURN still let the person pick cash or transfer whatever way the sale had been paid. The founder ruled that phase 2 is not accepted with it and asked for one rule for corrections and returns. Reproduced on `c9058f5` by a failing test before any change: a sale collected by card was refunded in cash out of a drawer filled by another sale (`ok`), a card collection on a credit sale likewise (`ok`), and a cash sale was «refunded by transfer» with nobody confirming a transfer (`ok`).

### Confirmed by the founder on 2026-11-15 (CONFIRMED, no longer open)

- D-P2-BACK-ORDER-001: collections are given back newest first, each by its own original way of paying.
- D-P2-DRAFT-TILL-001: a saved sale draft is continued only at the till and branch it was saved at.
- D-P2-DRAFT-CAP-001: at most 20 open drafts per seller; a draft lasts 24 hours from its last save.
- D-P2-CREDIT-CONSENT-001: money owed back becomes purchase credit only with the customer's agreement; it is never imposed in place of a refund that is due.

### What the code does now

| Id | What |
|---|---|
| P2-R4-01 | One rule and one piece of code for money going back: `src/modules/billing/money-back.ts` (`moneySources`, `planMoneyBack`, `hasUntracedBack`). `adjustInvoice` and `refundReturn` both call it; neither has a rule of its own. What was collected for a sale is the payment rows of its invoice (a sale on credit, an invoiced order) or, for a cashier sale paid in full, the sale itself (its cash or card, and purchase credit used on it). The amount is broken down newest first and each part goes back its own way. |
| P2-R4-02 | Cash goes back only from the drawer of the till it was put in: that till's open shift, locked, holding the amount (`drawer_closed`, `drawer_short`). Not the till of the sale when the cash was collected at another till, and not the company's cash. A part collected by card is REFUSED whole (`refund_back_provider`): no provider is called and no bank entry stands in for a refund. Cash collected outside a till is REFUSED (`refund_back_no_till`). Naming a way is accepted only when it is exactly how every part came in (`refund_back_original_only`). Every refusal is thrown before anything is written: no refund row, no entry, no drawer, no audit line of a refund that did not happen. |
| P2-R4-03 | A transfer back is recorded only when the person confirms they made it at the bank AND writes the bank's reference (`transferSent` + `transferRef`; `refund_transfer_unconfirmed`, `adjust_transfer_unconfirmed`). Both are kept (`refunds.transfer_ref`, `invoice_adjustments.transfer_ref`, the audit log with who confirmed). The platform moves and verifies no money: recording it is not making it, and the screens say so. |
| P2-R4-04 | Purchase credit: what was paid from the customer's credit goes back as credit (theirs; no new agreement). Money owed back is kept as credit only by `creditReturnToCustomer` / `backAs: customer_credit` with the customer's agreement recorded; the refund stays available. The credit is taken from the same breakdown (newest first), so the same money is never also paid back later. |
| P2-R4-05 | Migration 0041 (additive, plus one UNIQUE dropped on `customer_credit_moves (org_id, return_id)`): `return_refund_parts` (insert and read only, RLS forced) records each part against the collection it came from; its trigger refuses a part that turns one way of paying into another, gives back more than the collection brought in (counting corrections too), belongs to another sale, or takes cash from a till other than the one it entered. `refunds.method` gains `original`. A supplier's return (money received) keeps a single method. |
| P2-R4-06 | The return page offers no choice of cash, card or transfer for a customer: it lists how what is owed would go back, asks for the transfer confirmation and reference when a part is a transfer, and says a card part cannot go back from here. |

### Changed on purpose from earlier rounds, and said

- Round 2 (P2-R-02) paid a cashier sale's cash refund from the drawer of the till of the SALE, even when the money had been collected elsewhere (at the office, or by card). That is the same defect: a drawer paying what it never received. The drawer is now the one the cash was put in. Three tests that collected «at the office» and refunded from the till were corrected to collect at the till; the office case is tested as refused.
- «Otherwise refund by transfer» is gone: cash never becomes a transfer.
- A correction's transfer back now needs the bank's reference as well as the confirmation.

### Left as it is, and said (NOT COMPLETE)

- Because the order is strictly newest first and a refusal is whole, an older cash collection cannot be refunded while a newer card collection of the same sale is still to be given back. The card part is settled first (purchase credit by the customer's choice, or the accountant), then the cash goes back to its drawer. Refunding «around» the card part would break the confirmed order.
- A refund or a purchase credit of a return made before migration 0041 has no parts; a further refund on that sale is refused (`refund_needs_review`). Posting returns is off for every company until its policy is approved, so such rows exist only in the local checks databases.
- Card refunds through a provider (Q-P2-BACK-CARD-01), a cash safe outside the tills (Q-P2-REFUND-SAFE-01), offline approval, branch sync, ETA and tax certification remain separate production gates.

## ERP phase 2 — fix round 5, after the third independent review of `542b981` (2026-11-15)

The third review passed the earlier fixes and blocked the branch on two defects. Each was reproduced on `542b981` by a test before any change; nothing else in phase 2 was widened. Migration 0042 is additive.

| Id | Finding at `542b981` (reproduced) | What the code does now |
|---|---|---|
| P2-R4-01 | High. One bank reference (`TRX-1001`) was recorded for a return's refund, for a second return under another request key, and for a correction of an invoice written ` trx-1001 `: three `ok`, and the bank book went from 3000 to 1500. One real transfer could become several bank outflows. | A transfer back has ONE identity, shared by returns and corrections: company + bank account + the reference in a normal form (`bank_refund_transfers`, migration 0042; `claimTransferRef` and `recordBankTransfer` in `billing/money-back.ts`, called by `refundReturn` and `adjustInvoice`). The normal form is computed by the database (`app_transfer_ref_key`): no spaces or invisible direction marks, Arabic and Persian digits as Latin, upper case; punctuation is kept, so references a bank tells apart are never merged. A reference already recorded is refused (`transfer_ref_used`) whatever the request key or document, before anything is written. Two requests at the same moment wait on one lock for the reference; the table's UNIQUE (company, account, normal form) refuses a second row from any code. The table also refuses a row whose amount is not what its document sent back by transfer, and a deferred constraint refuses a part that goes back by transfer with no transfer registered. The same request sent again (same key) still returns the first result. Insert and read only; row-level security forced. |
| P2-R4-02 | Medium. Invoice 1000, 500 collected in cash, 700 returned, 200 paid back from the drawer: the summary said `givenBack: 0` (it read corrections only) while the drawer and the books showed the 200. | `invoiceSettlements` (`billing/service.ts`) reads the posted records of returns as well: `received` (money in, as collected), `givenBack` with `givenBackCash` and `givenBackBank` (from the parts of refunds and corrections, by the way each went back), `netRetained` (received − givenBack), `fromCredit` and `creditNotes` (no money), `keptAsCredit` (money the customer chose to leave as purchase credit), `creditReturned` (purchase credit that went back as purchase credit) and `owedBack` (what posted returns still owe the customer). The example now reads 500 / 200 cash / 300 kept / 500 by credit note / nothing owed. One function feeds the invoice page, the receipt page, the sales list and the cashier's recent sales (`settlementWords`, `SettlementLines`). Purchase credit and credit notes are never called money received or refunded. |

### Decided in this round (PROPOSED, for the founder and the accountant)

- The identity of a transfer is scoped to the company and its bank account. The books have one bank account (1102) and no table of bank accounts; the account is part of the key so a second account needs no new rule.
- Normal form: spaces, direction marks, digit script and letter case are ignored; punctuation is not (Q-P2-TRANSFER-REF-01).
- One transfer that pays several documents back, or two refunds of one return on one reference, is REFUSED. It needs one bank movement with explicit allocations: DEFERRED as a feature of its own (Q-P2-TRANSFER-ALLOC-01).

### Rows written before migration 0042

- A reference that is the first of its kind in the company is registered (`from_history`). A later row that repeats it is NOT registered, changed, merged or deleted: it is listed in `bank_refund_reference_conflicts` and on the treasury page («تحويلات رد للعملاء محتاجة مراجعة يدوية») for whoever may read the books, to settle by hand with the bank statement. Such rows can exist only where `542b981` ran: the local checks databases.

### Still not complete (production gates, unchanged)

- A reference is what a person wrote: evidence, not proof the bank moved the money. Matching against a bank statement is not built (Q-P2-BANK-RECON-01).
- Card refunds through a provider, cash refunds outside a till's drawer, offline operation and branch sync, electronic tax integration, and accounting, tax and legal sign-off.

## ERP phase 2 — fix round 6, after the review of `9587a77` (2026-11-15)

The review blocked the branch on two defects. Each was reproduced on `9587a77` by a test before any change (run on an isolated test database, below); nothing else in phase 2 was widened. Migration 0043.

| Id | Finding at `9587a77` (reproduced) | What the code does now |
|---|---|---|
| R5-01 | High. `BANK-011`, `BANK-<U+00AD>011` (soft hyphen) on a second return and `BANK<U+2011>011` (non-breaking hyphen) on a correction were three references: all `ok`, the bank book went from 3000 to 2400. 0042 removed only some invisible marks, so a hidden character made one transfer look like several. | One acceptance rule, decided by the database (`app_transfer_ref_problem`), asked by the service before anything is written and enforced by a CHECK on `bank_refund_transfers`: Latin letters, digits (Latin, Arabic-Indic, Persian), the ordinary space and `- / _ . : #`, at least 3 letters or digits, at most 100 characters. Anything else (soft hyphen, zero-width characters, direction marks and isolates, byte order mark, unusual spaces, tabs and line breaks, look-alike dashes, fullwidth letters, other scripts, control characters) is REFUSED with an Arabic message (`transfer_ref_invalid`), never dropped. The comparison key (`app_transfer_ref_match_key`, filled by the database on insert, UNIQUE per company and bank account) is for an accepted reference exactly the 0042 key; for older text it also sees through hidden characters, so a hidden duplicate in the history is found. The forms pass the reference exactly as typed (no JavaScript trim) and show the rule as a hint and a browser pre-check; a test checks the browser pattern and the database agree. |
| R5-02 | Medium. After a transfer of 200, one more transfer part of 100 written straight by the app role committed: parts 300, transfer 200. 0042 checked the amount only when the transfer row was inserted. | At COMMIT (deferred constraint triggers), for every refund and correction a change touches: a recorded transfer equals the sum of the parts that went back by transfer, and no part goes back by transfer without one. They fire on INSERT, UPDATE and DELETE of the parts and of the transfer, so the order rows are written in a transaction gives no false refusal. The three tables refuse UPDATE (`app_insert_only`), also for the table owner; the app role has no UPDATE or DELETE on them and cannot switch triggers off (`session_replication_role`, `DISABLE TRIGGER`: permission denied). No guarantee is claimed against a superuser. |

### Tests on an isolated database

The test run drops and rebuilds its database. Its name was fixed (`lafta_test`, and `lafta_upgrade_*` for three upgrade tests), so two runs on one server could wipe each other. It is now `LAFTA_TEST_DB` (default `lafta_test`, so nothing changes for anyone else), refused unless it is `lafta_test` or `lafta_test_<letters/digits>`; the upgrade tests use `<that name>_upgrade_*`; the global setup checks it is connected to that database as a role that is neither superuser nor able to bypass row-level security (`tests/test-db.ts`). This round ran on `lafta_test_p2r6`.

### Decided in this round (PROPOSED, for the founder and the accountant)

- The accepted characters of a bank reference (Q-P2-TRANSFER-REF-01, updated). A bank whose references contain other characters (for example Arabic letters or brackets) would need the rule widened by a recorded decision.
- An ambiguous reference is refused rather than cleaned: the person retypes it as on the bank's receipt.

### Rows written before migration 0043

Nothing is changed except the new comparison column. A row whose key repeats an earlier one keeps that column EMPTY (outside the UNIQUE) and is listed, with rows whose text breaks the new rule and transfers whose amount is not their parts, in `bank_refund_reference_conflicts` and on the treasury page, each with its reason, for a person to settle with the bank statement. The CHECK is `NOT VALID`: old rows are reported, not rejected. Such rows can exist only where `9587a77` ran: the local checks databases.

### Still not complete (production gates, unchanged)

Matching recorded transfers against the bank statement (Q-P2-BANK-RECON-01); one transfer for several documents (Q-P2-TRANSFER-ALLOC-01); card refunds through a provider; cash refunds outside a till's drawer; offline operation and branch sync; electronic tax integration; accounting, tax and legal sign-off.

## ERP phase 2 — fix round 7 (quality round), after the review of `e43cdb3` (2026-11-15)

The founder asked for the class of each defect to be closed, not the single case: a root cause, an audit of every path that decides by time, the neighbouring paths, and a coverage matrix. Migration 0044. Each finding was reproduced on `e43cdb3` first, by tests run against an untouched copy of that commit: 7 fail there and pass now; 4 guard tests pass on both.

| Id | Finding at `e43cdb3` (reproduced) | What the code does now |
|---|---|---|
| R6-01 | High. A return's posting began before a receipt and committed after it, then its 300 was refunded from that receipt's cash. The receipt was then reversed: cash 1000 → 0, and the customer owed 1000 again. | The reversal decides by relationships, never by time: refused when any part of a refund or correction drew on the receipt's payment rows, or when any return or correction on the invoice owes money back (total > settled), for returns of cashier sales AND of invoiced orders (the latter were never looked at before). The invoice, then the receipt's payment rows, are locked; a refund or correction locks the invoice before reading what was collected, and each part locks the payment it draws on. The database refuses the same when a payment row is marked reversed (`app_payment_reversal_guard`). |
| R6-02 | Medium. A mixed refund of 200 (100 transfer + 100 cash) got one more cash part of 100 written straight by the app role: refund 200, parts 300, committed. | At COMMIT (deferred constraint triggers, migration 0044), for every refund, return, correction, invoice and receipt reversal a transaction touches: a customer refund equals its parts, and its entry is exactly Dr 2103 / Cr 1101 cash parts / Cr 1102 transfer parts / Cr 2104 credit parts; a return's refunded and credited figures equal its parts and its purchase credit moves, and never exceed what it is worth; a correction's money back equals its parts, and its entry and credit move match them; an invoice's paid equals its live payment rows; a reversal undoes its whole receipt. |
| R6-03 | Low. The form accepted `A-1`, `---`, `ab `, which the database refuses (fewer than 3 letters or digits). | The browser pattern carries the same minimum (a lookahead). Nothing is trimmed anywhere: the form, the service and the database judge the exact same text. A test compares the pattern with `app_transfer_ref_problem` on fixed samples and 3,000 random strings. |

### Root cause, said plainly

1. **Time stood in for a relationship.** `posted_at` and `received_at` are `now()`, the moment a TRANSACTION STARTED. Who started first is not who committed first, nor who used whose money. The tests ran operations one after another, where start order and commit order agree, so they could not see it. No test held one transaction open across another on this path, although the drafts tests already did that.
2. **Each finding was fixed at the size it was reported.** Round 5 checked transfer parts against the transfer only, while the invariant is the refund document: its parts, its entry and its return's figures. The direct-write tests attacked only the tables just added. The older grants (the app role could UPDATE and DELETE payment rows, and set `invoices.paid` freely) were never audited.
3. **The form's rule was treated as a hint.** The pattern test compared only the character class and excluded the minimum length on purpose. That contradicts "one rule".
4. **A gap in the neighbours.** The reversal looked for returns by `pos_sale_id` only, so returns of invoiced orders never blocked it. Nothing was looking for that case.

### Every place that decides a money operation by time (audited)

The receipt reversal was the ONE place that decided whether money may be undone by comparing times, and it is fixed. The others are policy windows by design: the 24-hour life of a draft, a one-off approval's expiry, the return window, and session and token expiry. «Newest first» when giving money back orders the collections by `received_at`. That is a preference: correctness does not depend on it, because each part is capped by its own collection and goes back its own way, under the collection's lock.

### Not built, and said

- A view `money_back_inconsistencies` lists rows written before 0044 that would fail today. Nothing changes them, and no screen shows them yet.
- None of this binds a superuser, or the table owner switching triggers off.
- The receipt-reversal rule is deliberately broad: ANY money owed back on the invoice blocks the reversal and sends it to the accountant.

## ERP phase 2 — fix round 8 (quality round), after the review of `8b4d83d` (2026-11-15)

Three gaps of the same family, reproduced on an untouched copy of `8b4d83d` by `tests/review-round7.test.ts`, which runs unchanged on both versions: 6 tests fail there and pass now; 4 guard tests pass on both. Migration 0045, and an executable lock-order contract.

| Id | Finding at `8b4d83d` (reproduced) | What the code does now |
|---|---|---|
| R7-01 | Medium. A return's refund on invoice A and a correction of invoice B of the SAME customer deadlocked (`40P01`): the refund took the customer's credit, then the bank; the correction the bank, then the credit. Reproduced deterministically, by queueing both behind the customer's credit lock. Two neighbours deadlocked the same way: the reversal of a receipt that kept credit (bank, then credit) against a refund, and a cashier sale using credit (credit, then stock) against the cancellation of another invoice (stock, then credit). | ONE lock order for every path, by level: request → document → invoices (ascending) → payment rows → bank reference → till shifts (ascending) → customer credit → funds (cash, then bank) → stock (ascending item:warehouse, all of a step's rows before any moves) → document numbers (`src/server/kernel/lock-order.ts`). The correction takes credit before the bank and moves its stock last; the reversal takes credit before the money; return posting locks the invoice before the stock; a sale, return posting, correction, purchase receipt, order confirm, deliver and cancel, manufacturing, stock count and store orders lock all their stock rows sorted before moving any. The contract is checked at run time outside production: a lock taken out of order throws, naming both, and the suite runs every money path under it. |
| R7-02 | Medium. A receipt's reversal was not checked at COMMIT against its journal entry or its purchase credit move (0044 checked its amount and payment rows only). A reversal written straight by the app role with its money leaving the cash box although it came by transfer committed; so did a payment with no entry, or one posted to the wrong account. | One definition of «consistent» per document, used by the commit check AND the report: `app_reversal_problem` (its receipt, company, branch, whole amount and kept credit, every payment row, the receipt's own drawer, its own posted entry exactly Dr 1201 / Dr 2104 / Cr 1101 or 1102, one «reversed» credit move of −credit for the receipt's customer on that entry, or none); `app_receipt_problem` (allocations + kept = amount, its payments of its method, shift and entry on its customer's invoices, its entry exactly Dr money / Cr 1201 / Cr 2104, one «kept» move or none); `app_payment_problem` (a payment with no receipt: its own entry, exactly Dr 1101 or 1102 or 2104 / Cr 1201). |
| R7-03 | Medium. The report of old rows left out a refund with no parts: an old cash refund of 100 was not listed. | The report lists every customer refund whose parts are not its amount, in any method (`refund_without_parts`), every return or correction whose money back has no parts (`money_back_untraced`), and every receipt, payment or reversal its problem function names. In the round-2 checks database it lists three old cash refunds of 100 and their returns; nothing is changed. |

### Root cause, said plainly

1. **Every concurrency test used one invoice.** The invoice lock serialised everything behind it, so differences in the order of the LATER locks (credit, funds, stock) never had a chance to meet. A deadlock needs two documents that share a later lock: two invoices of one customer, or two documents with the same item. No test had that shape, and no inventory of lock order existed to say which shapes mattered.
2. **No lock order was written down.** Each path took locks in the order its code happened to need them. A contract that is not written cannot be checked. Now it is written, and checked.
3. **The reversal was older than the rule it needed.** Round 7 added journal checks for refunds and corrections, the documents being worked on, and checked the reversal's amount and payment rows, but not its entry or credit move. The question «which money documents have an entry and a credit move that could disagree?» was not asked of every document.
4. **The report was built from the new tables, not from the documents.** It looked for parts that disagreed, so a refund with no parts at all could not appear. Each report row is now defined by the same function as the commit check, or by the document itself.

### What this does not cover, and said

- The contract is checked outside production, by the test suite. In production the order is the same code, but an out-of-order lock is not detected at run time.
- Test fixtures and the demo seeder do several steps in one transaction on a database nobody else uses; they are marked `setupTransaction`, which a test forbids in `src/`.
- Two document-number counters are taken in one transaction only by a cashier sale on credit (POS, then INV); the contract does not order counters among themselves.
- PostgreSQL detects and ends a deadlock in a moment; this round removes the known ones rather than adding retries. A request that still fails gets an error, and nothing of it stays.

## ERP phase 2 — final acceptance closure, after the review of `16dca54` (CONDITIONAL, 2026-11-15)

The three findings of round 8 passed. Three acceptance points were left; each was reproduced first by `tests/acceptance-closure.test.ts`, written to run unchanged on `16dca54`: 7 tests fail there and pass now; 4 guard tests pass on both. Migration 0046, and one more rule in the lock-order contract.

| Id | Finding at `16dca54` (reproduced) | What the code does now |
|---|---|---|
| A1 | Medium. `countStock` locked the stock rows before checking `inventory.manage` (a regression of round 8's ordered stock locks): a cashier without the right waited behind another transaction's stock lock (`55P03` after 2 s) instead of being refused. Same class, found by the audit: a payment and a receipt locked the invoices before checking `payment.collect`; a receipt's reversal took its lock before checking `receipt.reverse`. | Each checks who may do it first, from rows that never change (the warehouse's, the invoice's or the receipt's branch), then locks. And the contract now checks it: in a member's transaction (`withOrg`), a lock of the invoice level or above is refused at run time, outside production, until a permission check has passed in that transaction (`src/server/kernel/lock-order.ts`). The whole suite runs under it and found no other path. A document row may still be locked first to read its branch. |
| A2 | Gap confirmed. The service refuses a receipt over invoices of two branches, but the commit check did not compare branches: a receipt of branch A written by the app role, paying an invoice of branch B or posting its entry in B, committed. | At COMMIT: a receipt's payment rows and the invoices they pay are of its branch, its till is a till of that branch, its entry is posted there; any payment row is of its invoice's branch; a payment with no receipt and a reversal post their entry in their own branch. Tested by hand-written rows, another company's attempt, and a hand-written receipt racing an honest one on the same invoice. |
| A3 | Medium. The report of old rows compared TOTALS only: an old refund recorded as 100 cash whose one part of 100 went back as purchase credit, or a return saying 100 refunded whose part was 100 of credit, was not listed. | Refunds, returns and corrections now have ONE definition of «consistent» each (`app_refund_problem`, `app_return_problem`, `app_adjustment_problem`), per way of paying back, as receipts, payments and reversals got in 0045. The commit checks and the report call the same functions. The report lists the two cases above as `refund_method_not_its_parts` and `return_not_its_parts`; nothing is corrected. |

### Root cause, said plainly

1. **Round 8 added locks without asking who may take them.** The lock-order contract said in which order locks come, not that a permission check comes before all of them. Locking all of a step's stock rows up front moved the stock lock in `countStock` above its permission check. Now the contract says both, and checks both.
2. **The neighbours had the same shape from the start.** A payment and a receipt read the invoice's branch under `FOR UPDATE` and checked the permission after; no test had a member without the right meet a lock held by someone else.
3. **The commit checks were written per amount and per method, not per branch.** The branch rule lived in the service only. «Which rules does the service enforce that the database does not?» had not been asked for branches.
4. **The report kept its own comparison for refunds, returns and corrections.** Round 8 made receipts, payments and reversals share one function between the commit check and the report, but left the older three on a total-only comparison in the view. Now all six documents share their function.

### What this does not cover, and said

- The authorization-first rule, like the lock order, is checked outside production by the test suite; in production the order is the same code. A permission check that passed for one thing counts for the transaction: the rule catches «no check before the lock», not «a check of the wrong permission».
- A document row (a return, an order, a till shift) is still locked first in some paths to read its branch; a member without the right can wait behind another person working on that SAME document, then is refused, with nothing written.
- Branch checks apply when a row is written; old rows of another branch are listed by the report, not changed.

## ERP phase 2 — POS permission before the till shift lock, after the review of `3d448a7` (CONDITIONAL, 2026-11-16)

A1 to A3 passed. One finding was left: `sell` called `lockSession` (the till shift, `FOR UPDATE`) before it checked `pos.sell` and `sale.credit`. Reproduced first by `tests/pos-permission-lock.test.ts`, written to run unchanged on `3d448a7`: 4 tests fail there (`55P03` three times, and a sale that went through after its right was taken away) and pass now; 1 guard test passes on both. No migration.

| Case at `3d448a7` (reproduced) | What the code does now |
|---|---|
| A cash sale by a member without `pos.sell` while another transaction holds the shift, with and without a request key: `55P03` after 2 s. | The shift's branch is read without a lock (a shift never changes till, a till never changes branch); `pos.sell` is checked there before the request key's lock and before any shared lock. Refused at once; an earlier sale is never returned to someone without the right. |
| A sale on credit by a cashier without `sale.credit`, shift held: `55P03`. | Every right the sale needs (`pos.sell`, `sale.credit`, `payment.collect` for paying now or using credit, `price.override`, `discount.give`) is checked by one function, `requireSaleRights`, before the shift, credit and stock locks. Refused at once with `credit_not_allowed`. |
| Neighbours on the same till: a discount without `discount.give`, closing a shift and opening one without `pos.sell`: `55P03`. | The same: closing reads the shift's branch, opening reads the till's branch, both without a lock, and check first. |
| `sale.credit` (or `pos.sell`) taken away while the sale waited for the shift: the sale went through on the access read at the start of the transaction. | The last check runs after every lock and before anything is posted, on the member's access read again inside the transaction (`currentAccess`); the rest of the sale uses that access. A right taken away before that point refuses the sale; one taken away after it is ordered after the sale. Closing a shift does the same. |

The approval path is unchanged: a sale run with a manager's approval passes `sale.credit` and `payment.collect` by its one-off grant; a retry of it finds the first sale after `pos.sell` alone, as before.

### Root cause, said plainly

1. **`lockSession` did not go through the lock-order contract.** It took `FOR UPDATE` without `lockOrder`, so the authorization-first rule of the last round never saw it. The audit then looked at the locks the contract reports, not at every `FOR UPDATE` on a shared row.
2. **The rule asked for «a check», not «the check».** Any passed permission counted. Now a lock can name the operation's own right (`lockOrder(..., { after: [...] })`): the till shift names `pos.sell` for selling and closing, `payment.collect` for a payment into it, and `return.refund`, `invoice.adjust` or `receipt.reverse` for cash leaving it. `tests/lock-order.test.ts` shows both sides: without `after` a check of another permission is accepted; with it, it is not.

### Adjacent paths reviewed

Every lock of a till shift: `sell`, `closeSession`, `openSession` (the till row) fixed here; a payment into a shift (after `payment.collect`), a receipt's reversal (after `receipt.reverse`), money back from a drawer by a return or a correction (after `return.refund` or `invoice.adjust`) already checked first and now name their right. A held sale draft is locked first, but only by the person who saved it.

### What this does not cover, and said

- The lock checker is a development check, not a guard: it runs outside production, and even with `after` it does not know the branch (`pos.sell` passed for branch A opens a shift lock of branch B in the checker). The guard is the service's own check in the shift's branch, and the tests that hold a lock while a member without the right tries.
- A right taken away after the last check and before COMMIT does not stop that sale; it is ordered after it.
- Locks that do not name their right still accept any passed check, as before.

## ERP phase 2 — one authorization point per operation, coordinated with changes of access in PostgreSQL, after the review of `6e4ab65` (BLOCK, 2026-11-16)

Codex found three more cases of the same class: a right taken away while an operation waited for a lock was still used by it. Checked first: Codex's version, the local head, the pushed branch and the build were all `6e4ab65`. Reproduced by `tests/access-consistency.test.ts`, written to run unchanged on `6e4ab65`: 9 of its 10 tests fail there, and three of them show an operation COMMITTED after the change that removed its right had committed:

| Case at `6e4ab65` | Outcome there |
|---|---|
| `sale.credit` taken away while a sale on credit waits for the sale number (after the late re-check of `6e4ab65`) | change committed first, the sale committed after it |
| the approving manager's `sale.credit` taken away while the approved sale waits for the shift | change first, approved sale after it |
| the approving manager suspended while the approved sale waits for the stock | change first, approved sale after it |
| `pos.sell`, `discount.give`, a membership ended, closing and opening a shift, a change written straight to the table | change committed while the operation waited; the operation was refused by the late check only because its wait came before that check |

### The rule (designed first, then built)

**One authorization point per operation, and changes of access excluded from the point to COMMIT.**

- `authorize(tx, ctx)` (`src/server/kernel/authorize.ts`) is the first thing an operation does that moves money or stock, or asks for, decides or runs a manager's approval: it takes the company's access lock **shared** (`pg_advisory_xact_lock_shared`, held to the end of the transaction), then reads the member's access and that the membership is active, into `ctx.access`. Every check after it reads that.
- Every change of access takes the same lock **exclusive**, in the database: a trigger on each table access is read from (`role_assignments`, `role_permissions`, `permission_exceptions`, `memberships`, `product_directory`; migration 0047), whoever writes it, the app role writing directly included. The key is the one the access services already took.
- Consequence: a change waits for every operation already past its point (they are ordered before it, and their rights were valid when checked); an operation reaching its point while a change waits or runs waits for it and reads the new access. Whatever an operation waits for after its point (the shift, the stock, a number, the approver's request), no change of access can commit in between. A manager's rights read by an approval are read after the point too.
- Deadlock-free by order: the access lock is the first lock of the transaction (the lock checker refuses any other lock before `authorize()` in a member's transaction, and the access lock after any other lock), and a change of access takes nothing an operation holds.
- It replaces the late re-check of `6e4ab65`, which could not cover a wait after it.

Where it is called: every write in POS (sale, shift open and close, till setup, drafts), approvals (ask, decide, run, reopen), billing, collections and credit, receipts' reversal, returns, corrections, inventory, purchasing, sales, manufacturing, treasury, expenses, payroll, assets, ledger approval and period close, documents posting, the store's orders and work orders. The full suite runs under the checker; it found every one of these that locks.

### Root cause, said plainly

1. **There was no defined moment at which access is decided.** Access was read once when the transaction began (`withOrg`), and each fix moved checks around that snapshot (before the lock, then again after the lock). A check placed anywhere still left a wait after it during which a change could commit.
2. **Changes of access and operations did not coordinate in the database.** Only two service paths took an access lock, exclusive, and no operation took it at all; a direct write took nothing. So no ordering existed between «right removed» and «operation committed».
3. **Approvals read the approver's rights the same way**, at one point with waits after it.

### Tests

`tests/access-consistency.test.ts` (10): `pos.sell` during the shift wait (with the retry of the request that sold, refused after), `sale.credit` during the number wait, `discount.give` during the stock wait, a membership ended, closing and opening a shift, a direct write to the table, the manager's right and the manager suspended during an approved sale's wait (the next approved sale `approval_revoked`, the used one returns its sale), an operation started while a change is uncommitted (waits, then refused), and a guard that sales do not wait for each other at the point. `tests/lock-order.test.ts` checks the point comes before every lock and that a check made before it does not count. `tests/pos-permission-lock.test.ts` now expects the change to wait for the sale.

### What this does not cover, and said

- A permission exception that expires by TIME (`expires_at`) is not a write: it counts as gone from the first authorization point after the moment.
- A change of access waits for the authorized operations of its company, normally milliseconds; if one of them waits long for a lock, so does the change, and new operations of the company wait behind a waiting change. Changes of access are rare and done by the owner; the trade is deliberate.
- Screens and reads do not take the point: what they show is advisory, and the operation decides.
- The lock checker is a development check; the guarantee is the database locks and the trigger, which run in production.
- Modules deferred by D-SCOPE (CRM, operations other than work orders, website, portal) write no money and do not take the point.

## ERP phase 2 — one decision point per transaction, for operations and changes of access, after the review of `93c3b1d` (BLOCK, 2026-11-16)

The point of `93c3b1d` held against rights taken away and memberships suspended. Codex found three defects of the rule itself; reproduced first by `tests/access-decision.test.ts`, written to run unchanged on `93c3b1d`: 6 tests fail there, 3 guards pass.

| Id | Finding at `93c3b1d` (reproduced) | Now |
|---|---|---|
| 1 High | Expiry compared with `now()`, the time the TRANSACTION began: a temporary `sale.credit` that ended while the sale waited for the access lock sold (`ok`), and an approval that ended while its execution waited ran (`ok`). | The decision time is read from the clock AFTER the lock (`app.decision_at`, `app_decision_time()`, migration 0048). Exceptions, approvals (their expiry and the window an approval gets) and held drafts are compared with it. |
| 2 High | A change of access checked the grantor BEFORE its exclusive lock: an admin whose `members.manage` was taken away while their change waited still added an exception, removed one, suspended a member, added a member and removed a role (all `ok`); a second owner who lost `org.manage` still switched a product off. | The same decision point, in mode `change`: exclusive lock first, then the decision time, then the grantor's access; every check after it. Every change path: `addException`, `removeException`, `setSellingRights`, `addMember`, `removeRole`, `setMemberStatus`, `setProductEnabled`. |
| 3 Medium | `40P01`: the membership service took the access lock then the membership row; a direct UPDATE took the row (PostgreSQL locks it before a row trigger runs) then the access lock in 0047's trigger. | One order, access lock before any row of an access table: services at their point; any other writer by a STATEMENT trigger (0048) that runs before the statement touches a row. Tested on memberships, exceptions and roles, service and direct write, in both orders. |

### The rule, in one place (`src/server/kernel/authorize.ts`)

One decision point per transaction, first, before any lock and any check: (1) the company's access lock, shared to operate, exclusive to change access; (2) the decision time from the clock; (3) the member's access at that time. What expired before the point never counts, however long the wait; what a right or an approval was AT the point is the decision (a right taken away after it is ordered after the operation; one that ends by time after it does not undo it). Two changes of a company are one after the other, each deciding on the grantor's access as the other left it. A transaction decided to operate may not change access (refused by the service, `access_mode`, and by the database, `55000`), so the shared lock is never upgraded. Everything that guarantees it is in PostgreSQL and runs in production; the lock checker only finds paths in tests.

### Waits and limits, measured

The access lock is waited for at most `LAFTA_ACCESS_WAIT_MS` (default 5000 ms); past it the transaction stops with `503 access_busy`, nothing written. Measured on the development machine (PostgreSQL 16, local; a sample, not a guarantee): the point alone p50 2.3 ms, p95 4 ms (300 transactions); a cash sale p50 17 ms (200); with 20 sales at once on one till, a change of access waited p50 289 ms, p95 608 ms (10 rounds), and those sales took p50 161 ms, p95 463 ms (they also wait for each other on the till). A change waits as long as the longest operation decided before it, and new operations of that company wait behind a waiting change, both bounded by the limit. Production numbers depend on the database and the load and are not measured.

### Root cause, said plainly

The point of `93c3b1d` was defined for operations only and took its time from the transaction, not from the decision. A change of access was a second kind of transaction with its own older order (check, then lock), and the trigger added for it locked after the row. One rule for both kinds, with one time and one lock order, closes the three together.

### Tests

`tests/access-decision.test.ts` (13): expiry of a right and of an approval while waiting for the point (refused), and after the point (stands); the grantor losing the right while each kind of change waits (refused, nothing written); the deadlock in both orders on memberships, and on exceptions and roles; two companies independent; the bounded wait; no upgrade, in the service and the database; two companies under load (sales, changes and suspensions at once: no deadlock, every outcome named, books balanced). The full suite ran in three batches (memory): 68 files, 499 passed, 1 skipped.

### Not covered, and said

- A writer that LOCKS a row of an access table before writing it (`SELECT … FOR UPDATE` on a membership, then UPDATE) outside the services can still deadlock with a service: no trigger runs on a SELECT. PostgreSQL detects it and stops one with `40P01`; nothing is written wrong. The services never do it.
- A writer with no company set (the database owner) is ordered by the row trigger of 0047 only.
- The waits above are a local sample.

## ERP phase 2 — ACCEPTED and merged into `main` (2026-11-16)

**CONFIRMED — D-P2-ACCEPT-001 (2026-11-16):** Codex's final verdict on `891d814` is **PASS**; the founder accepted ERP phase 2 functionally and approved merging it into `main` (fast-forward, no merge commit; `main` before the merge is kept as `backup/main-before-phase2-20261116` = `4826418`). No commercial deployment was made or is implied.

What phase 2 contains (with phase 1, the simple shop, which it is built on): sales on credit with a first payment; customer receipts over several invoices; customer purchase credit; one-off manager approvals; returns that settle debt first; a customer's fixed discount and the shop's logo on documents; internal documents with their identity; receipt reversals and invoice corrections; saved sale drafts; money given back only the way it came (till drawer, bank transfer with a recorded reference, purchase credit with consent); commit-time consistency checks of every money document and the report of old rows (`money_back_inconsistencies`); the lock-order contract; one decision point per transaction for operations and changes of access (`src/server/kernel/authorize.ts`, migrations 0047 and 0048).

Migrations 0028 to 0048 were added; none of 0001 to 0027 changed. Checked on copies (never on the originals) of the Phase 1 company data (Navalux, 29 migrations) and of the development database (27): upgraded to 48, journal, payments, sales, stock and access unchanged, 0 unbalanced entries, the report of old rows empty.

**Still DEFERRED or gated (unchanged by the acceptance):** the products deferred by D-SCOPE (CRM, operations, store, website and portal, directory, analytics); every paid service (D-COST-001); and the release gates: VAT and ETA (Q-P2-TAX-01), the return policy's legal approval (Q-P2-RETURN-LEGAL-01), card refunds (Q-P2-REFUND-TENDER-01, Q-P2-BACK-CARD-01), bank reconciliation (Q-P2-BANK-RECON-01), offline and branch-local work (Q-P2-OFFLINE-01, Q-LOCAL-03), the accountant's sign-off of accounts (Q-P2-ADJUST-ACCOUNT-01, Q-P2-RETURN-COST-01). Phase 3 is not started without the founder's approval.

## 2026-11-17 — the systems choice and the systems page, written where the original decision is read

**Why recorded again:** the browser check `scripts/browser/two-systems.mjs` still followed D-SYSTEMS-CATALOG-001 as first written (sign-up landing on the catalog, deferred systems listed there) and failed against `main`. The behaviour itself was decided on 2026-11-14 (UX-ONBOARD-01, UX-VIS-01) and `CLAUDE.md` already said so; only the original row did not point to it. No application logic changed.

- **Now:** the owner chooses Booking and/or the ERP on the sign-up form (only the systems the platform offers); sign-up lands on `/app`. «أنظمة الشركة» (`/app/settings/systems`) lists only what can be chosen and lets the owner switch a system on or off; it does not show deferred, paid or planned systems. Deferred systems stay closed on the server and say so at their own addresses.
- **Unchanged:** only `org.manage` chooses; nothing unavailable is selectable; employees get no catalog.
- **History:** the D-SYSTEMS-CATALOG-001 row above keeps its original text, with a pointer to the amendment. The browser check follows the current flow since `63811b6`.

## ERP phase 3, wave 1 — importing items, customers and suppliers (built 2026-11-17, waiting for review)

Source: the founder's phase 3 handoff package (`01_DECISIONS_AND_SCOPE.md`, `02_ACCEPTANCE_TEST_MATRIX.md`, `03_CLAUDE_CODE_HANDOFF.md`, 2026-11-17). The package refers to `LAFTA_PHASE3_DATA_MIGRATION_DECISIONS_v5.md`, which is not in the repository; its decisions are taken as the package summarises them. Design and safe defaults: `docs/architecture/LAFTA_ARCHITECTURE_IMPORT_WAVE1.md`.

| ID | Status | Decision |
|---|---|---|
| P3-DATA-IMPORT-001 | CONFIRMED | Excel, CSV and legacy-system migration are a product capability; not every vendor format or raw backup now. Built: CSV and XLSX. |
| P3-DATA-IMPORT-002 | CONFIRMED | Wave 1 = items, customers, suppliers (master records), no opening stock and no debts. Wave 2 (quantities, debts) is separate work. |
| P3-DATA-IMPORT-003 | CONFIRMED | Validate and preview first; import only rows explicitly approved; rejected rows reported and completed later; partial import. |
| P3-DATA-IMPORT-004 | CONFIRMED | An existing record: show the differences; an authorised person chooses update or skip; never an automatic update. |
| P3-DATA-IMPORT-005 | CONFIRMED | Similar names are possible matches, not identities: same / different / later. |
| P3-DATA-IMPORT-006 | CONFIRMED | Possible duplicates collected in one review list, not one prompt per row; unresolved rows can stay out of the import. |
| P3-DATA-IMPORT-007 | CONFIRMED (2026-11-17) | Within one company a barcode identifies exactly one item; an item may have several barcodes, each tied to its selling or packaging unit; no cross-company uniqueness. |

Built as PROPOSED defaults (not founder decisions; each has an open question): a SKU and a barcode share one code space (Q-P3-CODES-01); a unit is a label with no conversion (Q-P3-UNIT-01); a batch belongs to the person who uploaded it (Q-P3-OWNER-01); the import rights are the screens' own rights (Q-P3-PERM-01); limits and wait times (Q-P3-LIMITS-01); rows kept with no retention rule (Q-P3-RETENTION-01); fields an import may update (Q-P3-FIELDS-01).

Founder direction of 2026-11-17, before owner acceptance (built on the same branch):

| ID | Status | Direction |
|---|---|---|
| P3-IMPORT-UX-001 | CONFIRMED (founder direction 2026-11-17) | The kind of a file is suggested from its column names; when unclear or conflicting the person is asked; the person can change it before the import; a guess alone is never relied on. Built: `suggestKind`, the kind confirmed in the mapping step (`kind_confirmed`). Signals and wording: PROPOSED (Q-P3-KIND-01). |
| P3-IMPORT-UX-002 | CONFIRMED (founder direction 2026-11-17) | Encoding and sheet go under «إعدادات متقدمة»; a CSV's encoding is detected safely, and when not certain or the letters look broken the choice is shown with a real preview; a workbook with several sheets shows their real names and the first is not assumed; values are never changed silently. Built: `inspectImportFile`, status `choosing` (migration 0050). Detection rules: PROPOSED (Q-P3-ENCODING-01). |
| P3-FORM-LAYOUT-001 | CONFIRMED (founder direction 2026-11-17) | Forms take the full width with no narrow `max-width` and no sideways scroll; a button never presses on or overlaps a field: it gets its own row when space narrows; one spacing system for forms. Second review (same day): ONE form system for every ERP form («Forms: one layout system», `design-system.css`), every table in a `.table-wrap`, no word broken between letters; checked on every ERP page (30, with a shop's real operations) by `scripts/browser/erp-layout.mjs` at desktop, tablet, phone and zoom 125%/150%. |

Nothing of wave 2 is built. No deployment, no merge.
