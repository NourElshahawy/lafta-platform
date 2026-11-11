# LAFTA — Architecture note: access scope inside a company (2026-11-10)

Row-level security separates companies. It does nothing for branches inside a company: that is the services' job. This note records the rule the platform audit of 2026-11-10 enforced, so new code follows it.

## The three kinds of read

| Kind of record | Example | Check |
|---|---|---|
| Carries a branch | bookings, invoices, sales and purchase orders, stock (through its warehouse), employees, assets, production orders, tasks | `const scope = branchFilter(ctx.access, permission)` then `($n::uuid[] IS NULL OR x.branch_id = ANY ($n))` in the query. Never fetch everything and filter in the page. |
| Company-wide by nature | a payroll run, cash and bank book balances, financial statements, the journal, plan and integrations | `requirePermission(ctx.access, permission)` with no branch: the permission must be held for the whole company. |
| Company-level reference data | items, suppliers, services, customers, CRM leads | `requireInAnyBranch` (or `requireAnyOf` for several permissions). Any amounts shown next to them (stock on hand, what is owed) are still filtered by branch. |

A record with no provable branch is not shown inside a branch-limited total (decision D-REPORT-SCOPE-001); it is listed as BLOCKED, not split by guesswork.

## Deny wins

`access.grants` is computed after individual exceptions. A deny in one branch turns a company-wide grant into the remaining branches, so `branchFilter` returns a list and company-wide checks fail. Code must read `ctx.access` (or `accessForMembership` for another member), never the role tables. Since 2026-11-11 this also holds for `notify()` (recipients), the notification list and unread count (a sent notification is hidden while its permission is missing) and task assignment (`memberMayWork`, `listWorkers`).

## Writes

Lock the record, read its branch, then `requirePermission(access, permission, thatBranch)`. A record that belongs to a branch through another record (an online order through the store's warehouse) is checked against that branch for reads as well.

## Managing access

Giving a role is giving each of its permissions: the grantor must hold them in that place, sensitive ones need `org.manage`, and nobody changes their own access. Suspending or restricting someone who manages the company needs `org.manage`, and the company always keeps an active owner and an active access administrator.

## Pages

Every page calls the same services as the API. When a service refuses, the page shows a short explanation (`ifAllowed`), not the error screen.

## Tests

`tests/access-holes.test.ts`, `tests/report-branch-scope.test.ts`, `tests/api-permissions.test.ts`, `tests/denied-pages.test.tsx`. `npm run acceptance:check` walks a running demo as every role.
