> **CURRENT APPROVAL UPDATE — 2026-11-09:** **D-COST-001 is CONFIRMED**. The founder approved a no-new-paid-services operating constraint for early development: no new paid APIs or paid SaaS; prefer free/open-source references; local no-paid-API OCR with tenant-scoped limits and duplicate protection; any potentially paid integration stays disabled until separately approved and needs a free/local/manual fallback where feasible. This does **not** approve a particular OCR engine or monthly count (20 was an example), and does **not** promise free live hosting. Full decision: `LAFTA_ZERO_ADDITIONAL_COST_POLICY.md`. The historical stop-point in this baseline is superseded by later 53 D-ORG approvals and the full V1 directive.
> **D-COST-003 (CONFIRMED, 2026-11-09):** the per-org OCR allowance renews on the 1st of each calendar month and unused units do not carry over; quota amounts stay provisional; time zone of the month line is OPEN. Detail in Decisions Log.
> **D-COST-002 (CONFIRMED, 2026-11-09):** per-org OCR usage counts one completed reading; duplicate same-org docs and manual entry are free; technical engine failures are not charged; detailed policy in Decisions Log.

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

## 10. Checkpoint 2026-11-09 — Confirmed dashboard adaptation (D-UX-ADAPT-001)

The founder approved a company dashboard that puts first what matters to the person looking at it, based on the company's primary and secondary activities, the products the company has **switched on**, the viewer's **effective** role and permissions, and the branches they are **allowed** to see. Each product keeps its own workspace. Later customization is an approved direction only: widgets, settings screens, saving and priorities are not decided. The activity changes what comes first, never what someone may see or which product is on. Nobody may see restricted company or branch information through a figure, action, search result or link. The LAFTA operator console is a separate open question (Q-UX-02). The current screens are a reviewable prototype, **not** an approved final design (Q-UX-03).

**Source:** the founder answered «اه» to adopting an adaptive dashboard based on activity, enabled products and role, with customization later, in the context of the branch they may see. The authoritative record is the entry in `LAFTA_DECISIONS_LOG.md`.

**Unchanged:** D-COST-001, D-COST-002, D-COST-003, the company and product structure, and the open accounting, tax and offline questions.

