> **CURRENT POLICY UPDATE — 2026-11-09 (CONFIRMED D-COST-001):** The founder approved **Zero Additional Cost for initial development and testing**: no new paid APIs or third-party paid SaaS; prefer free/open-source references; local no-paid-API OCR with company-scoped limits and duplicate protection; any live integration that incurs cost remains disabled until explicit approval, with free/local/manual fallback where possible. This is a budget constraint, not a blanket claim that production operations are free. OCR quota values (e.g., 20/month), precise billing behavior and specific OCR technology are **OPEN**. This approved decision does not alter V1 full-scope directive or D-ORG-001..053. See `LAFTA_ZERO_ADDITIONAL_COST_POLICY.md` and `LAFTA_DECISIONS_LOG_FULL_V1_REPLACE.md`.
> **D-COST-003 (CONFIRMED, 2026-11-09):** the per-org OCR allowance renews on the 1st of each calendar month and unused units do not carry over; quota amounts stay provisional; time zone of the month line is OPEN. Detail in Decisions Log.
> **D-COST-002 (CONFIRMED, 2026-11-09):** per-org OCR usage counts one completed reading; duplicate same-org docs and manual entry are free; technical engine failures are not charged; detailed policy in Decisions Log.

# LAFTA — CURRENT SCOPE OVERRIDE / Discovery 7.0 (2026-11-07)

**FOUNDERS LATEST DIRECTION — USER-REQUESTED FIRST RELEASE SCOPE:** The entire general business platform is requested in V1, including Organizations, Dashboard, CRM, Operations, fully editable website, multi-mode bookings, complete ecommerce/payments, ERP & accounting/inventory, AI documents, Marketplace, subscriptions, automation, integrations, security and reporting. V2 is intended for changes/improvements, not for deferring any of these named domains.

**Do not confuse the founder's V1 scope directive with approval of each business rule.** D-ORG-001..053 remain CONFIRMED; D-ORG-054 onward and all detailed flows not explicitly approved remain PROPOSED/OPEN. The earlier advice to defer major modules to later releases is superseded **as a scope recommendation only**. No code or handoff prompt authorized.

New primary analysis file: `LAFTA_FULL_PLATFORM_ANALYSIS_V1.md` (64 KB / 27 sections; ERP images visually inspected). Supporting files `LAFTA_V1_SCOPE_REGISTER.md`, `LAFTA_ERP_SCREENSHOT_REVIEW.md`, `LAFTA_V1_USER_JOURNEYS.md`, `LAFTA_V1_OPEN_GATES.md`.

---

# LAFTA_PROJECT_CONTEXT — CURRENT CANONICAL SNAPSHOT

**Updated:** 2026-11-07 — Discovery Expansion 6.0  
**Authoritative approvals:** 53 decisions **D-ORG-001..053 CONFIRMED**.  
**Open:** D-ORG-054 and all remaining unresolved questions.  
**Proposed:** see `LAFTA_PROPOSED_DECISIONS_PACK.md` — no new founder approvals in this expansion.  
**Execution:** NO code, NO Claude implementation prompt, NO final stack/MVP decision.

## Source-of-truth precedence

1. Explicit founder approvals in `LAFTA_DECISIONS_LOG.md` control confirmation status.
2. `LAFTA_PRODUCT_BLUEPRINT.md` records implications, journeys and feature registry (includes historical snapshots).
3. `LAFTA_PROPOSED_DECISIONS_PACK.md` contains recommendations, all PROPOSED.
4. `LAFTA_FEATURE_REGISTRY_PROPOSED.md` and `LAFTA_OPEN_QUESTIONS.md` are supporting registers.
5. Older statements saying the project stopped after D-ORG-003 are **historical** and superseded by approval checkpoints through D-ORG-053. Do not silently change approved substance.

## CONFIRMED highlights

- Business & Digital Platform Ecosystem; not booking-only or ERP-only.
- Organization owns several products, has one primary and several secondary business activities, and a unified organization dashboard plus per-product management areas.
- Branches are optional 0..N operational units; product may serve 0..N branches; product/branch assignment is explicit, customer activation separate, readiness checks required.
- Disruptions block only affected new operations; existing commitments require human authorized review and are not auto-cancelled/rescheduled.
- Roles/permissions scoped by company, product and branch: templates + customized roles + individual exceptions; explicit DENY wins; no implicit permission inheritance; future-resource coverage is explicit and logged.
- Recovery of control and disputes have restricted support authority, independent review when high risk, protection of last admin, audit and privacy boundaries.
- Security containment is incident-scoped, time-bounded, independently reviewed for expansion/early reduction, and overlapping restrictions stay independent.
- Evidence/incident investigation keeps history; findings separate from residual-risk closure, may reopen with new evidence and extra approval for high risk.
- High-risk reopening criteria confirmed for evidence-backed ownership/control risk (D-ORG-049) and credible severe sensitive-data exposure risk (D-ORG-050).
- Identity evidence is first baseline highly sensitive data category; redacted copies stay highly sensitive by default, may be downgraded by an authorized person with documented analysis, without changing original (D-ORG-053). **Who can downgrade and if extra approval applies remains OPEN D-ORG-054.**

## Proposed direction (no approval)

The expansion proposes a complete reviewable decision register across security/document governance, organization lifecycle, core platform, booking, commerce, operations, and sustainable product sequencing. First roadmap gate should select a target customer and first product; then consider MVP boundary. Do not force all 100+ ideas into one MVP.

## Diagram — high-level product model

```mermaid
flowchart TB
  O[Organization] --> A[Primary + optional secondary activities]
  O --> B[0..N Branches]
  O --> P[1..N Products]
  O --> D[Organization dashboard]
  P --> S[Per-product management]
  P -. Explicit assignment .-> B
  O --> G[Roles + individual exceptions]
```

## Files to use

- `LAFTA_DECISIONS_LOG.md` — complete approval history, appendices explicitly proposed.
- `LAFTA_PRODUCT_BLUEPRINT.md` — historic full blueprint and proposal addendum.
- `LAFTA_PROPOSED_DECISIONS_PACK.md` — all new candidate decisions.
- `LAFTA_FEATURE_REGISTRY_PROPOSED.md` — per-candidate feature rows.
- `LAFTA_OPEN_QUESTIONS.md` — unresolved approval gates.
- `LAFTA_ROADMAP_PROPOSED.md` — recommended sequencing, no execution.
- `LAFTA_SOURCE_REVIEW.md` — exactly what references were / were not inspected.

## Next step

Founder reviews the proposed first-customer/first-product assumption and the scope of Foundation proposals. Nothing becomes CONFIRMED without explicit approval. No implementation started.

---

## Historical original vision and working agreement (preserved)

# LAFTA — Product Context & Decision Snapshot

**Status:** Discovery paused immediately after approval of three onboarding / product-structure decisions.
**Purpose:** Canonical handoff context for the ChatGPT project `LAFTA — Product Lab`.
**Important:** This is a product-analysis baseline, not an implementation specification.

## 1. Product Vision
Lafta is a Business & Digital Platform Ecosystem. It helps organizations run operations and create customer-facing experiences, including booking systems, company websites, online stores, and custom platforms. It must not be reduced to Booking or ERP alone.

## 2. Confirmed Decisions
1. The operating model supports multi-tenant SaaS and dedicated enterprise deployments.
2. Both businesses and customers use the platform.
3. Bookings can be created by customers and by business staff from a dashboard.
4. The booking engine must eventually support multiple booking models, not one narrowly defined type.
5. Websites, stores, and custom digital platforms are in the broad product vision.
6. Onboarding direction: **business-first, followed by product / experience selection**. The organization selects a primary business activity, Lafta recommends suitable tools, then the organization chooses what to create (booking, website, store, custom platform); more can be added later. Detailed behavior remains to be analyzed.
7. **YES to all three product-structure questions:**
   - One organization can own multiple digital products (e.g. booking system + website + store + custom platform).
   - One organization can have one primary business activity and multiple secondary activities.
   - Each digital product can have its own settings / management area, alongside a unified organization dashboard.
8. User is currently working alone and wants analysis and diagrams before implementation. **Do not write code or execution prompts unless explicitly requested.**
9. The analysis stops here for now; do not silently treat later ideas as approved.

## 3. Proposed Product Domains — NOT ALL APPROVED FOR MVP
- Platform Core & Administration
- Organizations & Business Management
- Multi-Booking Engine
- Marketplace & Discovery
- Websites & Digital Platform Builder
- E-commerce & Online Stores
- ERP / Inventory / Procurement
- Finance & Accounting
- Orders & Tracking
- Operations Management
- CRM & Customer Management
- AI & Document Intelligence
- Workflow Automation
- Communications & Notifications
- Analytics & Reporting
- Integrations & Developer Platform

Domain names and boundaries are provisional; some may merge or split during discovery.

## 4. Previous Architectural Direction — PROPOSED, NOT FINAL
- Begin with a modular monolith; avoid premature microservices.
- Support tenant isolation with explicit domain ownership.
- Prefer API-first contracts and shared platform services such as identity, permissions, organizations, audit, files, notifications, jobs, integrations.
- Dedicated deployments should ideally share the product codebase.
- Booking, payments, invoices, orders, inventory, and financial posting have separate lifecycles.
- Technical stack and database model remain undecided.

## 5. AI Receipt Workflow — PROPOSED
Photo/file upload → classify → OCR/extract → validate → human review/edit → confirm → create draft purchase/expense/inventory record → required approval → final posting. No autonomous final financial or stock transaction from extraction alone.

## 6. References
- Skedda — https://www.skedda.com/ (spaces / resource booking patterns)
- Mitti — https://mitti.com/ (operations / tasks / checklists)
- Sub-Tracker — https://github.com/sickn33/sub-tracker (recurring spending / subscriptions). Only README-level review has been discussed, not actual source-code inspection.
- ERP interface screenshots exist in user's Google Drive; not attached or reviewed as a complete data model.

## 7. Working Agreements
- Discuss in Egyptian Arabic; explain English technical terms.
- Distinguish **Confirmed**, **Proposed**, **Open Question**, **Deferred**.
- Work through one major decision at a time and visualize complex relationships with Mermaid diagrams, simple flows, tables, or wireframes.
- For each feature eventually document: objective, users, flow, data, permissions, edge cases, dependencies, acceptance criteria, MVP status.
- Keep a single authoritative feature registry and decisions log; avoid creating multiple competing truths.
- Each time the user approves or changes a decision, update the canonical docs explicitly; do not assume persistent automatic editing.
- Preserve the last stop point: the user approved all three questions about digital products, multi-activity organizations, and separate + unified dashboards.

## 8. Resume Point
When the user asks to resume, confirm that the project resumes *after* those three approved decisions. The next topic should be agreed together, without reopening approved decisions unless needed.

## 9. Future Handoff to Claude — AFTER ANALYSIS
Prepare a self-contained package: vision, scope, feature registry, decisions log, personas, workflows and diagrams, architecture, domain/data model, permissions matrix, integrations, roadmap, open questions and constraints. Do not start Claude implementation work during discovery.
