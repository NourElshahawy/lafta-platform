# LAFTA platform — working rules

**CONFIRMED — D-COST-001 (2026-11-09):** Initial LAFTA development and testing must not introduce or activate paid APIs or paid SaaS services. Prefer free/open-source references, verify licenses, and use them to study mechanisms rather than copying third-party platforms. AI receipt reading must have a local no-paid-API path with company-scoped quotas, duplicate handling and manual/human-review fallback. Block live paid integrations until the founder separately approves cost; disclose unavoidable hardware/production costs. Never assume a '20 documents/month' example is an approved quota. Consult `docs/product/LAFTA_ZERO_ADDITIONAL_COST_POLICY.md` and preserve existing confirmed decisions, tenant isolation and test gates.

## Where the decisions live

- `docs/product/LAFTA_DECISIONS_LOG_FULL_V1.md` and `LAFTA_DECISIONS_LOG.md`: every confirmed decision (D-ORG-001 to D-ORG-053, D-COST-001, D-COST-002, D-COST-003, D-UX-ADAPT-001, D-REPORT-SCOPE-001, and the founder direction of 2026-11-11: D-FIX-P1-001, D-BOOK-GUARD-001, D-PLATFORM-CONSOLE-001; and D-SITE-ENTRY-001, D-SITE-SHOWCASE-001, D-SITE-MOTION-001). D-ORG-054 is still OPEN. G-01 to G-04 and every paid service are DEFERRED by the founder.
- `docs/product/LAFTA_OPEN_QUESTIONS.md`: what is not decided. Do not turn an open question into code as if it were decided; keep it configurable and say so.
- `docs/product/LAFTA_ZERO_ADDITIONAL_COST_POLICY.md` and `docs/architecture/LAFTA_ARCHITECTURE_COST_GUARDRAILS.md`: the cost rule in detail.
- `docs/product/LAFTA_PROJECT_CONTEXT*.md` and `LAFTA_FEATURE_REGISTRY_PROPOSED.md`: context; proposed items there are not approved.

## How the cost rule is enforced in code

- `src/server/kernel/cost-policy.ts`: a paid service runs only when listed in `LAFTA_PAID_SERVICES` (`ai`, `whatsapp`, `email`, `payments`). An API key or a connected account alone does nothing. No automatic fallback to a paid service. Without approval the server makes no call to the provider at all, not even a free "check" call. `tests/zero-cost-default.test.ts` fails when a new outside host, network call or runtime dependency appears; `docs/LAFTA_ZERO_COST_AUDIT.md` lists every outside integration.
- Invoice reading is local by default (`src/modules/ai/local.ts`: pdftotext, Tesseract `ara+eng`, rules in `invoice-parser.ts`). Without those tools people type the fields. Nothing posts to the ledger without a person.
- The analytics summary is written by fixed rules (`src/modules/analytics/summary.ts`).
- Plan numbers in `src/modules/plans/service.ts` are code defaults, not approved prices or quotas. How a reading is counted follows D-COST-002 (see the Decisions Log): one unit per completed reading; duplicates in the company, typing by hand and engine failures are free. The allowance renews on the 1st of each calendar month with no carry-over (D-COST-003); the time zone of that line is open and set by `LAFTA_OCR_PERIOD_TIMEZONE` (default: each company's own).

## Engineering rules

- Every company table has row-level security (ENABLE + FORCE). The app role cannot bypass it. Migrations that backfill must `NO FORCE` the tables they touch and restore `FORCE`.
- Analytics and reports follow the branches of `reports.view` (D-REPORT-SCOPE-001): filter in the query on the branch the record carries (`reportScope` in `src/modules/analytics/service.ts`), never only on the screen. A figure with no provable branch is withheld from branch-limited people and listed as BLOCKED, not split by guesswork. A saved summary keeps its scope (`analytics_notes.branch_scope`).
- A list or a total is filtered by branch in its query with `branchFilter(access, permission)` (`src/server/kernel/access.ts`); `requireInAnyBranch` alone is only for company-level records. A record that is company-wide by nature (a payroll run, the cash and bank balances, financial statements) needs the permission company-wide. Giving a role follows the rules of giving a permission (`addMember`).
- A page whose data the member may not read says so in place (`ifAllowed` in `src/app/app/lib.ts`); it must not end in the error screen.
- The acceptance demo (`npm run acceptance:setup | start | check | passwords`) uses only `lafta_acceptance_demo`. Its passwords live in the git-ignored `.lafta-demo/`; never commit them. Current state and next steps: `docs/LAFTA_CURRENT_HANDOFF.md`.
- Who receives or reads something (a notification, a task) is decided from effective access (`accessForMembership`), never from the role tables alone.
- An operation that moves money or stock takes an idempotency key (`once()` in `src/server/kernel/idempotency.ts`, or the document's own key) and its form sends a hidden `formKey`. Requests without a key are never guessed to be duplicates.
- The first-run guide and the sign-up hints (`src/modules/dashboard/onboarding.ts`, `docs/architecture/LAFTA_ARCHITECTURE_SITE_ENTRY_ONBOARDING.md`) are links and soft order only: they never add a permission, never switch a product, and are shown to the company's owner only. Their design is PROPOSED (Q-ONB-01). The LAFTA Studio site (separate repository) only links to `/signup` and `/login`; it must never link to `/platform/login`, and the platform must not call the site.
- The platform operator console (`/platform`, `src/modules/platform/`, migration 0027) is read-only and has its own authorization: `platform_operators` is written only by the database owner (`scripts/platform-operator.ts`). It must never return a company's customers, amounts, documents or staff, and must never gain actions on a company without a recorded decision (Q-UX-02).
- CI: the repository is private. Do not start new GitHub Actions runs unless the founder asks (Q-CI-01); end the head commit message with `[skip ci]` and run `npm test`, `npm run typecheck` and `npm run build` locally.
- Money is integer piasters; tax in basis points. Posted journal entries are never edited, only reversed.
- No outside call inside a database transaction: two short transactions around it.
- Tests run against real Postgres (`npm test`, it recreates `lafta_test`). Never skip or disable a test to get green. Add a test with each change, including permission and cross-company cases.
- No production deployment, no deleting data, no enabling paid services, and no copying third-party code without a license review.
