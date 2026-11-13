# LAFTA — Reorganization Decision Checkpoint
**Date:** 2026-11-13  
**Status:** Founder-approved direction / pending repository synchronization  
**Source:** Explicit approval in this conversation, following discussion of the new visual references and two-product focus.  
**Important:** This is an **append-only decision checkpoint**, not a verified replacement of the repository's current files. It has **not** been committed or pushed to GitHub.

> Repository note (2026-11-13): copied here as the founder supplied it, for the record. Its decisions are appended to `docs/product/LAFTA_DECISIONS_LOG.md` (section "reorganization: D-REORG-001 to D-REORG-003"), and its questions are Q-REORG-01, Q-REORG-02, Q-DESIGN-02 and Q-CI-03 in `docs/product/LAFTA_OPEN_QUESTIONS.md`.

## A. Decisions log — approved direction to append

### D-REORG-001 — Preserve the existing repository and work on a separate branch
- **Decision status:** CONFIRMED.
- **Decision:** Continue LAFTA in the **same existing GitHub repository**, not a newly created repository. When implementation is authorized, use a **new dedicated branch** for the Booking + ERP reorganization. Do not develop directly on `main`.
- **Founder confirmation:** «موافق نعتمد نفس الريبو مع فرع جديد لإعادة تنظيم LAFTA، ونبدأ بمراجعة الموجود قبل أي تنفيذ.»
- **Rationale:** Preserve usable working systems, code history, migrations, tests, and prior research; reduce duplication and unnecessary rewrites while isolating the revamp from the stable branch.
- **Explicit sequence:** Inspect and assess what currently exists **before** deciding which parts to reuse, refactor, replace, or rewrite. Audit is the next stage; no implementation is authorized by this decision alone.
- **Not approved:** A specific new branch name, branch creation, code changes, PR, merge, removal, or data migration.

### D-REORG-002 — Near-term active focus: Booking and ERP
- **Decision status:** CONFIRMED as **work priority**, not a declaration that historical product vision is cancelled.
- **Decision:** Focus active reanalysis/re-design/redevelopment on (1) **Booking System** and (2) **ERP — accounting and inventory**, together with the minimal cross-cutting platform foundations they need (e.g., organization, identity, branch access, customers, permissions).
- **Other capabilities:** Retain existing code, notes, designs, and feature proposals with clear **DRAFT / DEFERRED-for-active-development** labels. Do **not** delete, disable, or move shared code before dependency and behavior review. Revisit other features after a founder decision.
- **Rationale:** A manageable, coherent execution focus for a solo founder.
- **Not approved:** Exact MVP functionality, deleting other products, or a new production deployment scope.

### D-REORG-003 — Visual identity as design direction
- **Decision status:** CONFIRMED as **visual reference/direction**; exact design tokens remain OPEN.
- **Decision:** Use the two founder-supplied visual references (Arabic RTL LAFTA dashboard and LAFTA homepage) as the common design direction for website, dashboard, and Booking/ERP experiences.
- **Observed character (descriptive, not exact specification):** RTL-first Arabic, bright lime highlights, charcoal/black text and controls, warm white/cream surfaces, rounded cards and buttons, clear typography and spacious layouts.
- **Not approved:** Precise color HEX codes, font families, component geometry, full responsive behaviors, or the correctness of illustrative mockup numbers/flows.

## B. Proposed feature registry scope updates (classification, not implementation)
| Domain | Work priority | Scope status | Code status |
|---|---|---|---|
| Booking | ACTIVE — priority | Detailed release scope OPEN | Audit existing code; no blanket claim |
| ERP / Inventory / Accounting / POS | ACTIVE — priority | Detailed release scope OPEN | Audit existing code; no blanket claim |
| Shared Platform Core (identity, organizations, branches, permissions, CRM dependencies) | ACTIVE AS NEEDED | Do not overbuild | Audit dependencies |
| Other candidate products and proposals | DRAFT / DEFERRED FOR ACTIVE WORK | Remain in long-term vision unless explicitly retired | Preserve existing artifacts and behavior pending inventory |

## C. Open questions — do not decide during the audit
1. Which branch name and base commit should be used after checking the actual GitHub default branch and remote `main`? **PROPOSED** name: `revamp/booking-erp-v2` (not approved).
2. Which Booking and ERP components are safe to reuse, need refactoring, or require replacement? Evidence and tests first.
3. How does the earlier recorded “all systems in V1” instruction relate to the new **two-system development priority**? Preserve historical text and flag the conflict without silently overwriting it.
4. Exact visual tokens, typefaces, RTL/LTR behavior, accessibility, responsive states, and screen-by-screen approval.
5. How should draft features be organized in the existing repository without accidentally breaking imports, migrations, audit trails, or tests?
6. Are GitHub CI and branch protection green/active? Previously reported UNKNOWN; verify before starting branch/PR work.

## D. Architecture and workflow notes
- Preserve the existing repository history and `main`; audit current `main` **and** relevant feature branches separately.
- Separate **decision approval** from **implementation status** and **release readiness**.
- Establish dependency mapping before any removal/archiving; cross-product foundations may be necessary for both active systems.
- Stage order: (1) verify repo state and audited inventory, (2) map shared dependencies and gaps, (3) decide component reuse/rebuild **one system at a time**, (4) approve designs, (5) authorize isolated development and PRs. No code or PR is approved by this checkpoint.
- Document previous and proposed design decisions without overwriting old evidence.

## E. Required synchronization at next authorized docs checkpoint
1. **Append D-REORG-001/002/003** to the current authoritative `docs/product/LAFTA_DECISIONS_LOG.md` after verifying IDs on the **live `main`**; do not replace the full log using this older ZIP copy.
2. Mark product work priorities (not implementation status) in the current `LAFTA_FEATURE_REGISTRY_PROPOSED.md` or its approved successor.
3. Add the open questions to `LAFTA_OPEN_QUESTIONS.md`, using unused IDs from the live repo.
4. Add the architecture/workflow notes to the current architecture/handoff source and indicate which old statements were superseded.
5. Keep this checkpoint attached to the ChatGPT Project until synchronized. **Nothing in GitHub has been changed by generating this document.**
