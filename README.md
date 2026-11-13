# LAFTA platform

منصة لفتة: الأساس (المنظمات، المستخدمين، الأدوار، الفروع، عزل بيانات كل منظمة) + أول شريحة للعيادات والصالونات: حجز ← فاتورة ← دفع ← قيد محاسبي ← رقم في الداشبورد.

The LAFTA product codebase. One TypeScript app (Next.js) split into modules, on PostgreSQL 16 with row level security.

**What the platform offers (2026-11-13, D-SCOPE-001..003):** two systems, Booking and the ERP, with the shared core. CRM, operations, the online store, the website and portal, the directory and analytics are **deferred**. Their code and data are kept and they are closed on the server for every company. `LAFTA_ACTIVE_PRODUCTS=all` opens them again, for example for development. The sections below about the deferred products describe code that is kept, not systems that are offered. See `docs/architecture/LAFTA_ARCHITECTURE_PLATFORM_OFFER.md` and `docs/drafts/DEFERRED_PRODUCTS.md`.

## Decisions

Product decisions are in `docs/product/` (decision log, open questions, context). **D-COST-001 — Zero Additional Cost for Development** is binding: no paid API or SaaS is added or turned on without the founder's approval; see `docs/product/LAFTA_ZERO_ADDITIONAL_COST_POLICY.md` and `CLAUDE.md`.

## Run it locally

Needs Node 22 and PostgreSQL 16.

```bash
npm install
cp .env.example .env.local          # adjust if your Postgres differs
npm run db:bootstrap                 # creates roles lafta_owner + lafta_app and database lafta
npm run db:migrate                   # applies db/migrations/*.sql as lafta_owner
npm run dev                          # http://localhost:3000 → sign up
```

`npm test` creates a separate `lafta_test` database from scratch each run (needs a superuser at `ADMIN_DATABASE_URL`, default `postgres:postgres@localhost`).

## How it is built

```
src/
  server/kernel/     shared rules every module uses
    db.ts            withOrg(): one transaction per request, sets app.org_id / app.user_id
    access.ts        what the member may do, org-wide or per branch
    permissions.ts   the permission list and the system roles
    http.ts          route wrappers: session, JSON-only writes, error mapping
    audit.ts         append-only audit log
  modules/
    identity/        users, passwords (scrypt), sessions (only a hash of the token is stored)
    orgs/            organizations, branches, members, role assignments
    catalog/         services, providers, customers
    booking/         appointments with a provider
    billing/         invoices and payments
    ledger/          chart of accounts, journal entries, trial balance, closed periods
    dashboard/       today's numbers, what needs attention, branch comparison
    crm/             leads, deals (pipeline), follow-ups, support tickets, customer timeline
    products/        the list of LAFTA systems shown on the company dashboard
    inventory/       items, warehouses, stock at weighted average cost, transfers, stock counts, reorder alerts
    purchasing/      suppliers, purchase orders, goods receipts, supplier bills and payments
    sales/           quotes and sales orders: confirm (reserve) → deliver → invoice
    reports/         income statement, balance sheet, receivables and payables ageing
    pos/             cashier registers, sessions, sales, closing with a cash count
    payroll/         employees, monthly payroll runs, approval and payment
    manufacturing/   recipes (versioned BOMs) and production orders
    assets/          fixed assets, monthly straight-line depreciation, disposal
  app/               Next.js pages and /api routes
db/migrations/       plain SQL, applied in name order
tests/               run against a real Postgres
```

A module talks to another module through its exported functions, never by reading its tables.

### Companies, activities and branches

- A company has one primary activity and any number of secondary ones (D-ORG-002); the list of activities is a starting list in `src/modules/orgs/activities.ts` (the final list is open).
- Branches are optional (D-ORG-005): a company can start with zero branches (an online-only business). Its first stock place is made with its first branch. Screens that need a branch say so.
- Products and branches (D-ORG-006 to 010): booking, the online store, the website and the directory can each serve no branch, one or many. A new branch is linked to a product only when someone does it ("Settings → branches in products"); a link alone does not show it to customers; showing it needs the product's essential checks (booking: a provider in the branch and a service; store: a warehouse in the branch), while a missing address is only a warning. If an active branch loses an essential check, only its new customer actions stop (the store stops taking orders), existing orders stay as they are, and the dashboard warns. Who may link and activate, and the final check lists, are open; for now it is whoever manages branches company-wide. Branches of companies that existed before are linked and active everywhere, as before.
- One person can belong to several companies. The header shows a switcher; the choice is kept in a cookie and membership is checked again on every request. "Settings → company data" also creates another company.

### Security of the public entry points

- **Rate limits** are counted in Postgres (`rate_limit_counters`), not in one process's memory, so every app server shares them (`src/server/kernel/rate-limit.ts`). Keys are stored as hashes.
  - Sign in: 10 failed tries per email in 15 minutes (a correct password does not count), 40 tries per address. When over, the answer is 429 before the password is checked.
  - Sign up 5 per address per hour; store orders 10 per address per store, 30 per address overall and 5 per phone per store every 10 minutes; website contact, directory questions and portal requests 5 per address per company and 20 overall every 10 minutes; uploads 30 per person per company every 10 minutes (the daily company cap stays).
  - The visitor's address comes from `x-forwarded-for` (set by the host, e.g. Vercel), or the header named in `LAFTA_CLIENT_IP_HEADER`. Without a trusted proxy it can be forged, so every address limit is paired with one that does not depend on it (per account, phone or company).
  - These numbers are security defaults, not product decisions.
- Writes to the API must be JSON from the same site (`Origin` checked); a test fails if a write route skips the guarded wrappers.
- Errors: unexpected errors answer `internal` with no detail; a duplicate answers without table or constraint names. Logs go through `logError`, which drops the database's row detail and hides emails and long tokens.
- Every answer carries `X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`, `nosniff`, `Referrer-Policy: same-origin` (portal, order and recovery links carry secrets in the path) and a closed `Permissions-Policy`.
- The scheduled job (`/api/cron/run`) also deletes finished rate-limit windows and ended sessions.

### Accounts: password, recovery, invitations

- **Change password** (Settings → حسابي): needs the current password (5 wrong tries per 15 minutes, then 429). Every other session ends; this one stays. A notice mail is written.
- **Recovery** (`/forgot` → `/reset/<token>`): the answer is the same whether the email has an account or not, and also when the limit (3 per email, 10 per address per hour) is reached. The link works once, for 30 minutes; a newer link cancels the older one; two uses at the same moment cannot both pass. Setting the new password ends every session of the account.
- **Invitations** (Settings → الفريق): a person without a LAFTA account becomes "invited" and gets a link (7 days, once) to choose a password; accepting activates the membership and signs in. "رابط جديد" cancels the old link; "الغي الدعوة" cancels it. Someone who already has a LAFTA account is added directly, as before (whether they should accept first is an open question).
- Links hold 32 random bytes; only their sha256 is stored. Links are built from `LAFTA_APP_URL`, never from the request's Host header (production without it builds no links).
- **Mail (D-COST-001):** no real mail service is used. `LAFTA_MAIL_DRIVER=file` (default outside production) writes each message as a `.eml` file in `LAFTA_MAIL_DIR` (default `.lafta-mail/`, git-ignored); `off` (default in production) only records it as held. `smtp` is a placeholder that needs `email` in `LAFTA_PAID_SERVICES` and is not built. `mail_outbox` records recipient, kind and outcome, never the message (which holds the link). While mail does not leave the server, the team page shows the invitation link once (2 minutes) so the inviter can pass it on by hand.

### Tenant isolation

- The app connects as `lafta_app`: not a superuser, no `BYPASSRLS`, owns no tables.
- Every table with an `org_id` has `ENABLE` + `FORCE ROW LEVEL SECURITY` and a policy `org_id = app_current_org()`. A test fails if a new table with `org_id` is added without it.
- `withOrg(userId, orgId, fn)` opens a transaction, sets `app.org_id` and `app.user_id` with `set_config(..., true)` (gone at commit), then checks the user is an active member before `fn` runs.
- Foreign keys between organization tables are composite `(org_id, id)`, so a row cannot point at another organization's row.
- `users` and `sessions` are not per organization (one person can belong to many) and have no RLS.

### Permissions

Code checks permissions such as `invoice.issue`, never role names. A role can be given for the whole organization or for one branch. System roles: owner, admin, branch manager, accountant, receptionist, service provider. The last owner cannot be removed.

- Individual exceptions (D-ORG-016/017): a member can get one more permission (allow) or lose one (deny), for the whole company or one branch, optionally until a date. An explicit deny always wins over any allow; a deny in one branch removes that branch from a company-wide allow (and then company-wide checks for that permission fail, the careful reading while scope-overlap rules are open). "Settings → team" shows each member's effective permissions and where they come from.
- Nobody changes their own permissions; a grantor can only allow or deny what they hold in that place; sensitive permissions (company, members, integrations, approvals, audit) need `org.manage` (D-ORG-021, interim until the sensitive list is decided).
- The company always keeps at least one member who can manage access: a deny, role removal or suspension that would leave none is refused (D-ORG-022).

### Money and the books

- Amounts are whole piasters (`bigint`). Tax rates are basis points (1400 = 14%).
- Issuing an invoice posts Dr 1201 receivables / Cr 4101 revenue / Cr 2201 VAT. A payment posts Dr 1101 cash or 1102 bank / Cr 1201. Both in the same transaction as the invoice or payment.
- The database refuses: an unbalanced posted entry, any change to a posted entry, posting into a closed period, and a manual entry approved by its own author.
- Invoice numbers are gap-free per organization per year: `INV-2026-000001`.
- The dashboard revenue is read from posted journal lines, so it cannot disagree with the books.

### Quantities

- Stock, purchase, quote, cashier and invoice quantities are `numeric(14,3)`, so 2.5 m of cable is exact. Old whole quantities kept their value in the upgrade.
- Each item has `qty_decimals`: 0 means whole units only (the default for every item, old and new), up to 3. A whole-unit item asked for 2.5 is refused with a clear message, in the screens and the API. Lowering an item's decimals is refused while its stock or open orders hold finer quantities.
- Amounts never use floating point: the quantity is taken in thousandths and qty × price is computed with integers, rounded half up to the piaster (`src/server/kernel/quantity.ts`). Partial receipts are valued as the difference of rounded running totals, so they add up to the supplier bill exactly.
- Temporary values until decided: at most 3 decimals, and the decimals are set per item, not per unit. The online store, recipes, manufacturing orders and maintenance parts still take whole quantities.

### Returns

- A return starts from its original document: a cashier receipt, an invoiced sales order, or a purchase order (to the supplier, for quantities the supplier billed). Its status moves draft → pending_review → approved → posted, or to rejected or cancelled.
- No line can come back more than it was sold or billed, counting every open return, even when two requests arrive at the same moment (the original document is locked).
- Each customer line has a condition: sellable (goes back to its original warehouse), damaged (no stock, cost to 5110), or "needs inspection" (the default). Posting waits until every item is checked.
- Approving (`return.approve`) is separate from posting, and paying the refund (`return.refund`) is a third step. By default the approver cannot pay the refund. A cash refund of a cashier sale is taken from that register's open drawer.
- **Posting is off for every company** (`return_settings.posting_enabled = false`) until the return policy is approved. Until then returns can be drafted, reviewed and approved, but nothing reaches stock or the books.
- **`org.manage` alone cannot switch posting on** (audit P0-2). The LAFTA platform must first record the approval of the return policy (founder and accountant) in `platform_policy_approvals`, with `scripts/approve-policy.ts` run as the owner role; the app role can only read that table. The service answers `policy_not_approved`, a database trigger refuses the switch on any path, and a revoked approval locks posting again. No approval is recorded anywhere today: the policy is an open question.
- The treatment used once posting is on is a proposal for the accountant to confirm: the original price, discount, tax and cost, in proportion, as new entries. A customer return posts Dr 4103 sales returns, Dr 2201 VAT / Cr 2103 refunds payable; and Dr 1301 inventory (or 5110 damaged) / Cr 5102 cost of sales. A supplier return posts Dr 2101 / Cr 1401 VAT, Cr 1301 at average cost, and the difference to 5111. Posted entries are never edited, and a posted return and its credit note (CN-) or debit note (DN-) never change.
- Open decisions, all configurable and not decided by the code:
  - the return window (none by default);
  - the refund method (cash, card or transfer today; store credit and offsetting an unpaid invoice are not built);
  - the cost of returned goods;
  - the tax treatment;
  - who approves;
  - whether items needing inspection may go back to stock.

### Cash and bank protection

- Two balances are kept apart. The **book balance** of the cash (1101) and bank (1102) accounts is what the posted entries say. The **real bank balance** is what the bank statement says; an accountant types it in (`journal.create`) and the screen "الخزنة والبنك" shows the difference with the books on that day. It never changes the ledger.
- Every payment out of cash or bank is checked against the book balance before it posts: supplier payments, expenses, buying an asset, paying salaries, and cash or card refunds to customers (money a supplier pays back is not checked). Payments from the same account wait for each other, so two at once cannot spend the same balance.
- A payment beyond the book balance is refused for everyone without `payment.overdraw` (owner only by default; it can be given to one person as an exception, by the owner only). Whoever holds it can go ahead, with a reason, and the payment is kept as an exception "waiting for review". Someone with `journal.approve` other than the payer marks it accepted or questioned, and the dashboard shows the open ones.
- The company can switch overdrafts off for everyone ("never"). The default is "with permission and review".
- Opening balances are entered as a manual journal entry (an accountant drafts, a second person approves). Until then, cash and bank are zero in the books.
- For the accountant to decide (not decided by the code): whether paying beyond the balance is ever acceptable and up to what amount; whether the check is per company (today) or per branch drawer; whether it should use the real bank balance or the book balance (today: the book balance); whether an expense posted from a scanned receipt should follow the same rule for its reviewer (today it does); and how often the bank statement must be entered.

### Prices, receipts and invoices

- An item has one sale price for the whole company. Changing it needs `price.manage` (owner and admin by default, or an explicit company-wide exception) and a reason; every change is kept in `item_price_changes` (old price, new price, who, when, why), which the app can only add to. A new price applies to new sales and quotes only.
- Selling at another price needs `price.override` and a cashier discount needs `discount.give`, checked in the service, so the API cannot skip them.
- Each cashier sale and each invoice stores a fixed copy (`snapshot`) of what was printed: company, branch, customer, item names, quantities, prices, discounts, taxes, totals, payment method. Renaming an item or branch later does not change it, and the database refuses to change an invoice's copy. Documents made before this copy existed are shown from their own amounts with today's names, and the page says so.
- The receipt page (`/app/erp/pos/receipts/:id`) and invoice page (`/app/erp/invoices/:id`) print from the browser; "Save as PDF" in the print window downloads them. No outside PDF, email or print service is used.
- These are internal documents, not official Egyptian Tax Authority e-invoices or e-receipts. No ETA compliance is claimed.
- Open (not decided, kept as the careful default): prices per branch, scheduled price changes, whether a confirmed quote keeps its price after a change (today it does), and who besides the owner and admin may change prices.

### Bookings

A Postgres exclusion constraint refuses two live bookings for the same provider that overlap in time, even when the requests arrive together.

## The app frame (UX prototype, not final)

- **Look (2026-11-13, D-REORG-003):** the LAFTA design system, first version. The tokens and components are in `src/app/design-system.css`, the icons in `src/app/app/shell/icons.tsx`, and the rules in `docs/design/LAFTA_DESIGN_SYSTEM.md`, with the founder's two references beside it. The ERP's sections are listed in the side menu, and a section's pages show as pills on the page. Screenshots of the same pages before and after: `PLATFORM_URL=… node scripts/browser/identity-shots.mjs`. Choices are PROPOSED (Q-DESIGN-02, Q-DESIGN-03).
- **Company dashboard** (`/app`), adaptive per decision D-UX-ADAPT-001 (`src/modules/dashboard/adaptive.ts`): today's numbers for the branches the member may see (or the branch they chose), up to three first actions, one setup step when the company's main product still misses its first step, what needs attention, branches this month (only with two or more), and "أنظمة الشركة" with each product's state (مفعّل / محتاج إعداد / غير مفعّل). The company's activities only change the order and the setup step; permissions, branches and products that are off decide what may appear. A cashier gets the till (shift state, latest receipts, no amounts). The order and look are code defaults, not approved (Q-UX-03, Q-UX-05, Q-UX-07).
- **Product workspaces**: each product (`/app/bookings`, `/app/crm`, `/app/erp`, `/app/ops`, `/app/store`, `/app/website`, `/app/marketplace`, `/app/analytics`) has one header, its maturity ("شغال" / "نسخة أولى، فيها أجزاء ناقصة"), the tabs the member may open, and what is still missing. A page the member may not open, a product they have no role in, and a product the company switched off each show a clear state; the services refuse on their own too.
- **Branch context**: the branch chooser in the menu lists only branches the member may see; the choice (cookie `lafta_branch`) is checked again on every read and cleared when switching company.
- **Products on/off** (`/app/settings/systems`, `POST /api/orgs/:orgId/products`): owner only, audited, data kept. Off removes the product's permissions for every member and stops its public pages (store, site, portal, directory). Who may switch products and whether the plan decides it are open questions.
- **Search** (`/app/search`, `GET /api/orgs/:orgId/search?q=`): customers, leads, items, suppliers, store orders, and invoices, sales and purchase orders and tasks only in the member's branches.
- The menu is a convenience: every page, action and API checks permissions on the server. The LAFTA platform-owner console is not part of this app and was not built.

## API

All writes must be `application/json` (this plus a `SameSite=Lax` cookie blocks cross-site requests). A write whose browser `Origin` names another site is refused with 403 `cross_site`; requests with no `Origin` (scheduled jobs) rely on the other checks. Money in piasters.

| Method | Path | Permission |
| --- | --- | --- |
| POST | `/api/auth/signup` `{name, email, password, organization: {name, businessType}}` | none |
| POST | `/api/auth/login`, `/api/auth/logout` | none |
| GET | `/api/me` | signed in |
| POST | `/api/orgs` | signed in |
| GET | `/api/orgs/:orgId` | member |
| GET/POST | `/api/orgs/:orgId/branches` | `branches.manage` to create |
| GET/POST | `/api/orgs/:orgId/members` `{email, name, roleKey, branchId?}` | `members.manage` |
| GET/POST | `/api/orgs/:orgId/services` `{name, durationMin, price, taxBp?}` | `catalog.manage` to create |
| GET/POST | `/api/orgs/:orgId/providers` `{name, branchId}` | `catalog.manage` |
| GET/POST | `/api/orgs/:orgId/customers` | `booking.manage` to create |
| GET | `/api/orgs/:orgId/bookings?from=&to=` | `booking.view` (filtered to your branches) |
| POST | `/api/orgs/:orgId/bookings` `{branchId, customerId, serviceId, providerId, startsAt}` | `booking.manage` |
| POST | `/api/orgs/:orgId/bookings/:id/status` `{status}` | `booking.manage` |
| POST | `/api/orgs/:orgId/bookings/:id/invoice` | `invoice.issue` |
| POST | `/api/orgs/:orgId/payments` `{invoiceId, amount, method}` + optional `Idempotency-Key` header | `payment.collect` |
| GET/POST | `/api/orgs/:orgId/journal` | `journal.view` / `journal.create` |
| POST | `/api/orgs/:orgId/journal/:id/approve` | `journal.approve`, not the author |
| GET | `/api/orgs/:orgId/trial-balance` | `journal.view` |
| GET | `/api/orgs/:orgId/dashboard` | `dashboard.view` |
| GET | `/api/orgs/:orgId/audit` | `audit.view` |
| GET | `/api/orgs/:orgId/crm/summary` | `crm.view` |
| GET/POST | `/api/orgs/:orgId/crm/leads` `{name, phone?, email?, source?, interest?}` (same open phone/email returns the existing lead) | `crm.view` / `crm.manage` |
| POST | `/api/orgs/:orgId/crm/leads/:id` `{action: "qualify" \| "lose" \| "convert", reason?, opportunity?}` | `crm.manage` |
| GET/POST | `/api/orgs/:orgId/crm/opportunities` `{customerId, title, value, expectedClose?}` | `crm.view` / `crm.manage` |
| POST | `/api/orgs/:orgId/crm/opportunities/:id` `{stage, reason?}` (won/lost need a reason and are final) | `crm.manage` |
| GET/POST | `/api/orgs/:orgId/crm/activities`, POST `/crm/activities/:id` marks it done | `crm.view` / `crm.manage` |
| GET/POST | `/api/orgs/:orgId/crm/tickets`, POST `/crm/tickets/:id` `{status, resolution?}` | `crm.view` / `crm.manage` |
| GET | `/api/orgs/:orgId/crm/customers/:id` customer timeline | `crm.view` |
| GET/POST | `/api/orgs/:orgId/items` `{name, sku?, unit?, kind?, salePrice?, taxBp?, reorderLevel?}` | `inventory.view` / `inventory.manage` |
| GET/POST | `/api/orgs/:orgId/warehouses` `{name, branchId}` | `inventory.view` / `inventory.manage` |
| GET | `/api/orgs/:orgId/stock` levels and reorder alerts | `inventory.view` |
| POST | `/api/orgs/:orgId/stock/transfer` `{itemId, fromWarehouseId, toWarehouseId, qty}` | `inventory.manage` (both branches) |
| POST | `/api/orgs/:orgId/stock/count` `{warehouseId, reason, lines: [{itemId, counted, unitCost?}]}` | `inventory.manage` |
| GET/POST | `/api/orgs/:orgId/suppliers` | `purchase.manage` |
| GET/POST | `/api/orgs/:orgId/purchase-orders` `{supplierId, warehouseId, lines: [{itemId, qty, unitCost}]}` | `purchase.manage` |
| POST | `/api/orgs/:orgId/purchase-orders/:id` `{action: "approve"}` (`purchase.approve`), `"cancel"`, `"receive"` `{lines: [{lineId, qty}], idempotencyKey?}`, `"bill"` `{supplierRef}` | `purchase.manage` |
| POST | `/api/orgs/:orgId/vendor-bills/:id/payments` `{amount, method}` + optional `Idempotency-Key` | `purchase.manage` |
| GET/POST | `/api/orgs/:orgId/sales-orders` `{customerId, warehouseId, opportunityId?, lines: [{itemId, qty, unitPrice?}]}` | `sales.manage` |
| POST | `/api/orgs/:orgId/sales-orders/:id` `{action: "confirm" \| "deliver" \| "invoice" \| "cancel"}` | `sales.manage` (+ `invoice.issue`) |
| GET | `/api/orgs/:orgId/reports/income-statement?from=&to=`, `balance-sheet?asOf=`, `receivables`, `payables` | `reports.view` |
| GET/POST | `/api/orgs/:orgId/pos/registers` `{name, warehouseId}`; POST `/pos/registers/:id` `{openingCash}` opens a session | `pos.manage` / `pos.sell` |
| POST | `/api/orgs/:orgId/pos/sessions/:id` `{action: "sell", method, lines: [{itemId, qty, unitPrice?, discount?}]}` (+ `Idempotency-Key`) or `{action: "close", countedCash}` | `pos.sell` |
| GET | `/api/orgs/:orgId/pos/sales/:id` the receipt as printed (fixed copy) | `pos.sell`, `pos.manage`, `reports.view` or `journal.view` in the sale's branch |
| GET/POST | `/api/orgs/:orgId/items/:id/price` history; POST `{newPrice, reason}` changes the sale price for new sales only | `inventory.view` / `price.manage` (company-wide) |
| GET | `/api/orgs/:orgId/invoices/:id` the invoice as issued, plus payments so far | `invoice.issue`, `payment.collect`, `sales.manage`, `journal.view` or `reports.view` in its branch |
| GET/POST | `/api/orgs/:orgId/returns` `{kind: "pos_sale" \| "sales_order" \| "supplier", sourceId, reason, lines: [{sourceLineId, qty, condition?}]}` (+ `Idempotency-Key`) | `pos.sell` / `sales.manage` / `purchase.manage` in the branch |
| GET/POST | `/api/orgs/:orgId/returns/:id` `{action: "submit" \| "approve" \| "reject" \| "cancel" \| "condition" \| "post" \| "refund", ...}` | maker, `return.approve`, `return.refund` |
| GET/POST | `/api/orgs/:orgId/return-settings` `{postingEnabled, windowDays, refundNeedsSecondPerson}` | `org.manage` to change |
| GET | `/api/orgs/:orgId/funds` book cash and bank, the latest real bank balance and its difference, overdraft exceptions | `journal.view` |
| POST | `/api/orgs/:orgId/funds/bank-statements` `{statementDate, balance, note?}` | `journal.create` |
| POST | `/api/orgs/:orgId/funds/exceptions/:id` `{decision: "accepted" \| "questioned", note?}` | `journal.approve`, not the payer |
| GET/POST | `/api/orgs/:orgId/funds/settings` `{overdrawPolicy: "with_permission" \| "never"}` | `org.manage` to change |
| GET/POST | `/api/orgs/:orgId/employees`, `/payroll` `{period: "2026-11"}` | `payroll.manage` |
| POST | `/api/orgs/:orgId/payroll-lines/:id` `{daysWorked, allowances, deductions}`; `/payroll/:id` `{action: "approve"}` (`payroll.approve`) or `{action: "pay", method}` | `payroll.manage` |
| GET/POST | `/api/orgs/:orgId/boms` `{itemId, outputQty, lines}`, `/manufacturing-orders` `{bomId, warehouseId, qty}` | `manufacturing.manage` |
| POST | `/api/orgs/:orgId/manufacturing-orders/:id` `{action: "start" \| "complete" \| "cancel", producedQty?, scrapQty?}` | `manufacturing.manage` |
| GET/POST | `/api/orgs/:orgId/assets` `{name, branchId, cost, salvage?, lifeMonths, startDate, paidFrom}`; POST `/assets/depreciation` `{period}`; POST `/assets/:id` disposes | `assets.manage` |
| GET/POST | `/api/orgs/:orgId/ops/tasks` `{branchId, title, assigneeMembershipId?, dueOn?, priority?, sensitive?}` (GET also creates due recurring tasks) | `ops.view` / `ops.manage` |
| GET/POST | `/api/orgs/:orgId/ops/tasks/:id` `{action: "status", status, note?}` \| `{action: "comment", body}` \| `{action: "assign", membershipId}` | assignee with `ops.work`, or `ops.manage` |
| GET/POST | `/api/orgs/:orgId/ops/recurring` `{branchId, title, frequency, weekday?, dayOfMonth?, startsOn, skipDates?}` | `ops.manage` |
| GET/POST | `/api/orgs/:orgId/ops/inspection-templates` `{name, items: [{question, kind, min?, max?}]}` | `ops.manage` |
| GET/POST | `/api/orgs/:orgId/ops/inspections` `{templateId, branchId, assetId?}`; POST `/ops/inspections/:id` `{answers, complete?, incompleteReason?}` | `ops.work` |
| GET/POST | `/api/orgs/:orgId/ops/incidents` `{branchId, title, category, severity}`; POST `/ops/incidents/:id` `{status, resolution?}` | `ops.work` / `ops.manage` |
| GET/POST | `/api/orgs/:orgId/ops/assets`, `/ops/work-orders` `{assetId, problem}`; POST `/ops/work-orders/:id` `{action: "status" \| "request_part", ...}` | `ops.manage` / `ops.work` |
| POST | `/api/orgs/:orgId/ops/work-order-parts/:id` issues a requested part | `inventory.manage` |
| GET | `/api/orgs/:orgId/ops/report` | `ops.view` |
| GET/POST | `/api/orgs/:orgId/store` `{name, slug, warehouseId, deliveryFee?, freeDeliveryOver?, codEnabled?, transferEnabled?, transferInstructions?, isPublished?}` | `store.view` / `store.manage` |
| GET/POST | `/api/orgs/:orgId/store/products` `{itemId, description?, imageUrl?, position?, isPublished?}` | `store.view` / `store.manage` |
| GET | `/api/orgs/:orgId/store/orders?status=placed` | `store.view` |
| POST | `/api/orgs/:orgId/store/orders/:id` `{action: "confirm" \| "ship" \| "deliver" \| "cancel", reason?}` | `store.manage` (+ `sales.manage`, `invoice.issue`, `payment.collect`) |
| GET | `/api/stores/:slug` the published store and its products | none |
| POST | `/api/stores/:slug/orders` `{name, phone, address, city?, notes?, paymentMethod, lines: [{itemId, qty}]}` + optional `Idempotency-Key` | none |
| GET | `/api/stores/:slug/orders/:token` the order behind the visitor's private link | none |
| GET/POST | `/api/orgs/:orgId/website` `{name, slug, accent?, phone?, whatsapp?, address?, hours?, seoDescription?, isPublished?}` | `site.view` / `site.manage` |
| GET/POST | `/api/orgs/:orgId/website/pages` `{title, path}` | `site.view` / `site.manage` |
| GET/POST | `/api/orgs/:orgId/website/pages/:id` `{action: "add_section" \| "update_section" \| "move_section" \| "remove_section" \| "info" \| "publish" \| "restore" \| "delete", ...}` | `site.manage` |
| GET/POST/DELETE | `/api/orgs/:orgId/customers/:id/portal-links` (POST returns the link secret once; DELETE revokes all) | `crm.view` / `crm.manage` |
| GET/POST | `/api/orgs/:orgId/marketplace` `{name, slug, category, city, area?, tagline?, description?, phone?, whatsapp?, isListed?}` | `market.manage` |
| GET | `/api/market?q=&category=&city=` search listed businesses | none |
| GET | `/api/market/:slug` one listed business | none |
| POST | `/api/market/:slug/inquiries` `{name, phone, message}` becomes a CRM lead | none |
| GET/POST | `/api/orgs/:orgId/expenses` `{branchId, date, supplierName, supplierRef?, accountCode, description?, subtotal, tax?, paidFrom: "cash" \| "bank"}` | `expense.record` |
| GET/POST | `/api/orgs/:orgId/ai/documents` `{branchId, fileName, contentBase64}` (photo or PDF, up to 5 MB; read by AI when it is on) | `expense.record` |
| GET/POST | `/api/orgs/:orgId/ai/documents/:id` `{action: "read" \| "post" \| "discard", ...expense fields for post}` | `expense.record` |
| GET | `/api/orgs/:orgId/analytics?months=6` | `reports.view` |
| POST | `/api/orgs/:orgId/analytics/notes` asks the AI for a short summary and keeps it | `reports.view` |
| GET, POST | `/api/orgs/:orgId/notifications` the member's own notifications; POST `{ id? }` marks one or all read | member |
| GET, POST, DELETE | `/api/orgs/:orgId/integrations` WhatsApp and Paymob settings (secrets are never returned) | `integrations.manage` |
| POST | `/api/orgs/:orgId/integrations/:provider/verify` checks the saved credentials with the service | `integrations.manage` |
| GET | `/api/orgs/:orgId/plan` the LAFTA plan, usage and limits | `members.manage` |
| GET | `/api/platform/overview` the LAFTA platform operator's overview: counts and company metadata only | platform operator (not a company permission) |
| GET, POST | `/api/cron/run` runs the scheduled job (needs `Authorization: Bearer $CRON_SECRET`) | cron |

### CRM

A won deal never creates an invoice by itself: selling goes through booking or (later) a sales order. Closing a deal or a ticket needs a written reason or resolution. The accountant role has no CRM access.

### ERP

- Stock is valued at weighted average cost per item and warehouse. Every change is an append-only `stock_moves` row; `stock_levels` holds the running quantity, value and reserved quantity. The database refuses negative stock and reserving more than is on hand.
- Postings: goods receipt Dr 1301 inventory / Cr 2102 goods received not billed; supplier bill Dr 2102 + Dr 1401 input VAT / Cr 2101 suppliers; supplier payment Dr 2101 / Cr cash or bank; delivery Dr 5102 cost of goods sold / Cr 1301; sales invoice Dr 1201 / Cr 4102 sales revenue / Cr 2201 VAT; stock count differences against 5103.
- A supplier bill can only cover goods already received, at the order's prices, and the same supplier invoice number cannot be entered twice.
- Quantities are whole units for now. Project costing, price differences on supplier bills, returns, credit notes and bank reconciliation are not built yet.
- Cashier: one open session per register (unique index). A sale posts cash or card / sales revenue / VAT and cost of sales / inventory in one entry; closing compares counted cash with opening cash plus cash sales and posts the difference to 5104.
- Payroll: gross = base × days ÷ 30 + allowances; approval needs `payroll.approve` (owner) and refuses negative pay, then posts Dr 5201 / Cr 2301 net and 2302 deductions. Income tax and social insurance are not computed yet; they are entered as deductions until an accountant confirms the rules.
- Manufacturing: an order copies its recipe's components when created; starting moves components to work in progress (1302) once; completing puts good units into stock at material cost and the scrapped share into 5105.
- Fixed assets: straight-line monthly depreciation, one row per asset and month, never into a closed period; disposal writes off the remaining book value.
- Migrations that fill data for existing organizations must lift `FORCE ROW LEVEL SECURITY` on every table they read, including `organizations`; `tests/upgrade.test.ts` checks this.

## Not in this first step

Phone OTP and password reset, inviting by email (an added member without a password is stored as `invited`), card checkout (Paymob credentials can be saved and checked), deposits and cancellation fees, credit notes, and screens beyond the first path (setup, bookings with invoice and payment, today's numbers). Shops need point-of-sale selling, which is not built yet. The tax rate (14%) and medical-service exemption need an accountant's confirmation before launch.

### Operations

- Tasks keep an append-only history (created, status, comment, assignment). A task can only go to someone with `ops.work` in its branch. A sensitive task cannot be closed without a note (also a database CHECK). Done and cancelled are final, and cancelled tasks never count as done.
- Recurring rules (daily, weekly, monthly, with skip dates) create tasks when the operations screens load. A unique (rule, date) key means running it again never duplicates.
- Inspection checklists are versioned: saving the same name makes a new version and archives the old one. A failed item or a number outside its limits fails the inspection and opens a high-priority follow-up task. Closing an incomplete inspection needs `ops.manage` and a reason.
- Incidents must be operational, safety or security. Resolving one needs a resolution.
- Maintenance work orders take the equipment out of service. The technician requests parts; only someone with `inventory.manage` issues them, which takes stock out at average cost and posts Dr 5107 maintenance / Cr 1301 inventory, once per part. A work order cannot be finished while parts are still waiting.

### Online store

- Visitors have no account. `store_directory` (readable by anyone, writable only by its own organization) maps a store address to its organization; `withVisitor` then sets that organization so row level security applies exactly as for a member. Unpublished stores and products are invisible.
- Prices always come from the items; the visitor only sends item ids and quantities. Placing an order reserves the stock in the same transaction, so the last piece cannot be sold twice.
- Staff: confirm makes a sales order (the reservation moves to it), ship delivers it (stock out at average cost, Dr 5102 / Cr 1301), delivered issues the invoice and records the payment (cash on delivery, or the bank transfer). Cancelling before shipping releases the stock. The delivery fee is a service item on the invoice.
- Not built yet: card payments (needs a payment provider such as Paymob) and returns after delivery. Orders are rate limited per visitor and store and per phone (see Security).

### Website builder and customer portal

- One site per organization at `/w/:slug`, with pages made of sections: hero, text, services (live prices from the catalog), store products, contact, and FAQ. Sections are checked against a schema and rendered as plain text. Links can only be https, `tel:`, an anchor, or a path inside the site.
- Edits change the draft only. Publishing copies the draft to what visitors see and keeps an append-only numbered version; restoring an old version publishes it again as a new version. The site cannot go live before its home page is published.
- The contact form creates a CRM lead with source "website" (once per open lead with the same phone or email). A hidden field catches simple bots.
- Customer portal: staff make a private link from the CRM customer page. Only the SHA-256 of its secret is stored, the secret is shown once, links expire (30 days by default) and can be revoked. With the link, the customer sees only their own bookings, invoices, online orders and support tickets, and can open a ticket (at most 5 open).
- Not built yet: custom domains (needs DNS setup) and image upload (images are https links for now). Public forms are rate limited (see Security).

### Marketplace

- Public directory at `/market`: a business fills its listing (category, city, area, contact) and chooses to be listed. Row level security lets anyone read listed rows only; a draft is visible only inside its organization.
- The listing links to the business's website and online store when they are published. Listing needs a phone, WhatsApp, or a published site or store.
- "Ask them" creates a CRM lead with source "marketplace" in that business only (once per open lead with the same phone).
- Not built yet: reviews and ratings (need moderation), paid placement, and maps.

### AI and analytics

- **No paid AI by default (decision D-COST-001).** Invoices are read by free local tools: a PDF's own text with `pdftotext`, photos and scanned PDFs with Tesseract OCR in Arabic and English (`apt install tesseract-ocr tesseract-ocr-ara poppler-utils`), then fixed rules pick out the supplier, tax ID, invoice number, date, items, subtotal, VAT and total, with warnings when something is missing or does not add up. Without these tools people type the fields. The paid Claude reader runs only with `LAFTA_PAID_SERVICES=ai` and `ANTHROPIC_API_KEY`; a key alone does nothing and nothing falls back to it.
- Invoices and receipts: a photo or PDF is checked by its first bytes, stored in the database (never changed after upload), and read into fixed fields. A person reviews the fields next to the image; only then is an expense recorded. Reading runs between two short transactions, never inside one, as a separate process with a time limit. A failed read is saved and the document waits for manual entry.
- The same file is read once per company: its SHA-256 opens the earlier document (when the person may see that branch), or reuses an earlier reading by the same reader version. Fingerprints are never matched across companies or into branches the person cannot open. A document being read is marked `processing`, so two requests never read it twice; a job left by a crash is taken over after ten minutes.
- The plan's monthly reading limit follows D-COST-002: one unit per reading the engine completed (even with missing fields); the same file again in the company, typing by hand, and an engine that failed, timed out or never ran use nothing; concurrent requests are charged once. A reservation left by a crash stops counting after ten minutes. The allowance renews on the 1st of each calendar month and unused units do not carry over (D-COST-003); the month line is drawn in the company's time zone unless `LAFTA_OCR_PERIOD_TIMEZONE` sets one for all companies (open question). Uploading and typing by hand are never blocked by it. The limits in the code (30/50/300/2000) are starting values, not approved; see `docs/product/LAFTA_OPEN_QUESTIONS.md`.
- Expenses (paid in cash or from the bank) post Dr the expense account + Dr 1401 input VAT / Cr cash or bank. Accounts the system posts by itself (cost of sales, depreciation, salaries, etc.) cannot be picked. The same supplier receipt number cannot be entered twice. New accounts: 5108 rent, 5109 utilities. Expenses on credit and goods for stock go through purchasing.
- Analytics: revenue, expenses and net by month from the ledger, bookings and no-shows, new and returning customers, lead sources and conversions, top services and products, and biggest expenses. The summary is written locally by fixed rules from these numbers (no AI, no network) and kept as an append-only note.

### Notifications, integrations and plans

- Notifications: an online order, a website or marketplace message, a portal request, or a high or critical incident notifies every active member who holds the permission for that work (`store.manage`, `crm.manage`, `ops.manage`), for the whole company or for that branch. Each member sees only their own; the bell in the header shows the unread count.
- Integrations: a company connects its own WhatsApp Business number (phone number ID, access token, approved reminder template) and Paymob account. Secrets are encrypted with AES-256-GCM using `LAFTA_SECRET_KEY` (32 random bytes, base64; `openssl rand -base64 32`), bound to the organization and provider, and never shown again (only the last four characters). "Test" checks them with the service between two short transactions.
- Sending WhatsApp messages costs money, so it is off until the founder approves it (`LAFTA_PAID_SERVICES=whatsapp`); waiting messages are marked skipped with the reason shown. Saving an account still works; "Test" (which calls the provider) is refused with `paid_service_off` until `whatsapp` (WhatsApp) or `payments` (Paymob) is approved. Every outside integration and its default state is listed in `docs/LAFTA_ZERO_COST_AUDIT.md`.
- Reminders: confirmed bookings in the next day get one WhatsApp reminder each (a unique key per booking), sent about 24 hours before. Messages go to `message_outbox` first and are sent outside any transaction; network errors are retried up to 3 times, rejected ones are marked failed and shown on the dashboard. Without a working channel waiting messages are marked skipped.
- The job runs from `/api/cron/run` every few minutes (set `CRON_SECRET`, at least 16 characters, and call it with `Authorization: Bearer ...`), and also after the dashboard loads. `scheduler_directory` holds only organization ids and due times, so the job can find which companies are due.
- Plans: every new company starts a 14-day trial. Plans (starter, growth, pro) all include every system and differ in branches, members and AI-read documents per month; adding one over the limit is refused, and after the trial ends adding them is refused until the plan is renewed. Prices are not set yet. Only LAFTA changes a plan: `npx tsx scripts/set-plan.ts <org-id> <starter|growth|pro|cancel> [months]` as the database owner.
- Not built yet: card checkout with Paymob (the store takes cash on delivery and transfers), order updates over WhatsApp, email and SMS, and paying for LAFTA inside the app.

## The LAFTA platform operator console

`/platform` (sign in at `/platform/login`) is for whoever runs LAFTA itself. It is not a company dashboard and is read-only.

- Who may open it is a row in `platform_operators`, a table the app role has no right on. Only the database owner adds one: `npx tsx scripts/platform-operator.ts grant <email> ["note"]` (also `revoke`, `list`), with `OWNER_DATABASE_URL`. Sign-up, the app and the API cannot. The account must already exist.
- It shows platform totals, each company's metadata (name, activity, plan and status, number of branches and members, products switched off, whether its store, site and listing are public, how many actions were logged in 30 days), the state of outside services on this server, queue counts, recorded policy approvals, and its own audit trail.
- It never shows a company's customers, invoices, amounts, salaries, documents or staff names, and has no actions: no impersonation, no suspending or deleting a company, no plan or payment change. An operator who is not a member of a company is refused by that company's pages and API like anyone else.
- A company owner gets 404 on the page and 403 on the API. Every view is written to `platform_audit`, which the app can neither edit nor delete.

## Idempotency keys

Send an `Idempotency-Key` header (8 to 100 characters) with `POST /expenses`, `/assets`, `/stock/transfer`, `/payments`, `/vendor-bills/:id/payments`, cashier sales, returns and store orders. The same key again returns the first result; the same key with different content answers `409 idempotency_conflict`. Without a key every request is its own operation. The app's forms always send one.

## Acceptance demo (try every role by hand)

A separate local database, `lafta_acceptance_demo`, with three companies owned by one person and one sign-in per role. It never touches `lafta`, `lafta_test` or `lafta_demo_shop`, and never drops anything.

```bash
npm run acceptance:setup       # builds it once (about a minute); run again: only new passwords
npm run acceptance:start       # http://localhost:3000 on the demo database, paid services off
npm run acceptance:check       # in another terminal: signs in as every account, opens every page, tries the refusals
npm run acceptance:passwords   # new passwords for every demo account
```

- Passwords are random and different per account. They are printed once and written to `.lafta-demo/ACCEPTANCE_ACCOUNTS.md`, which git ignores, with each account's company, role, branches and the pages it can open. Never copy them into the repository.
- Companies: «محل لفتة للأدوات الكهربائية» (two branches: stock, suppliers, purchases, a cashier shift, an invoiced order, returns waiting for review), «ليالي للتجميل والسبا» (two branches, four months of bookings, invoices, expenses, an online store, a site, a directory listing) and a services company with no branches (CRM only).
- The platform operator: `operator@platform.lafta-demo.example.com`, an account with no company, signs in at `/platform/login`.
- Roles with a sign-in: owner (all three companies), admin, a manager for each branch, a cashier for each branch, a company accountant, a branch-only accountant, reception, and a customer-follow-up employee. A customer opens their portal with a private link (in the same file). There is no separate CRM role (custom roles are deferred).
- Another port or database: `LAFTA_ACCEPTANCE_PORT=3100`, `LAFTA_ACCEPTANCE_DB=lafta_acceptance_2` (the name must start with `lafta_acceptance_`). If `next dev` is already running in this folder, stop it first or use `npm run build` and `npx next start -p 3100` with `DATABASE_URL` pointing at the demo database.

## Demo company

`npm run db:seed-demo` creates **ليالي للتجميل والسبا**, a ladies' salon and spa with two branches (Nasr City, and Sheikh Zayed, which opened four months ago) and six months of history. Sign in as `demo@lafta.app` / `LaftaDemo2026`. The team (admin, two branch managers, accountant, two receptionists) uses the same password; the script prints their emails.

- About 1,900 bookings with invoices and payments (cash, card, transfer), no-shows and cancellations, about 500 customers with Egyptian names and mobile numbers, and next week's bookings.
- Rent, electricity, internet and cleaning each month; salaries as monthly journal entries, and this month's payroll waiting for approval in LAFTA.
- Products bought from two suppliers into both warehouses, cash desk sales today, a published online store with three orders, a published website, a marketplace listing, CRM leads, deals and tickets, daily operations with an incident and a work order, and the growth plan.

Everything goes through the app's services, so the books, stock and numbering follow the normal rules. To date the past correctly the script moves its own process clock to each day it replays, and moves creation times (customers, bookings, leads, payments) back as the database owner; journal entries are never edited. Run it on an empty database, or pass another email: `npm run db:seed-demo -- you@example.com YourPassword123 [days]`. It needs `DATABASE_URL` and `OWNER_DATABASE_URL`.
