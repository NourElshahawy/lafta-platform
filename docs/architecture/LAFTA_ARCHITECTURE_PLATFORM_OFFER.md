# What the platform offers: two systems, the rest deferred

Status: built on 2026-11-13 after the founder direction of that day (D-SCOPE-001 to D-SCOPE-004 in the Decisions Log). The list of offered systems is a founder decision. The way it is enforced is an implementation choice, open to review.

## The rule

The platform offers **Booking** and the **ERP**, together with the shared core: accounts, companies, branches, roles and permissions, tenant isolation, audit, notifications, search, the shared customers page and the platform operator console. **CRM, operations, the online store, the website and customer portal, the LAFTA directory and the analytics workspace are DEFERRED.**

A deferred product is closed for every company. It is closed in the same way, and at the same two points, as a product that one company switched off (products/activation.ts, since PR #29):

| Point | What it does | Code |
|---|---|---|
| Access | The product's permissions are removed from every member, the owner included. Every screen, form action and API route that checks a permission refuses on the server. | `accessForMembership` in `src/server/kernel/access.ts` |
| Public pages | The store, the website, the customer portal and the directory return "not found" to visitors. | `productEnabled` and `isOffered` in `src/modules/products/activation.ts`, plus guards in `marketplace/service.ts`, `portal/service.ts` and `app/market/page.tsx` |

Nothing is deleted or moved: no code, table, migration, row or test. Data already saved stays as it is. When a product comes back, it opens again with that data.

## The switch

`LAFTA_ACTIVE_PRODUCTS`, read by `offeredKeys()`:

| Value | Offered |
|---|---|
| unset or empty (the default) | `booking`, `erp` |
| `all` | every product, as before 2026-11-13 |
| a list such as `booking,erp,crm` | those, and only names in `OFFER_KEYS` |

`OFFER_KEYS` is the seven company products plus `analytics`. `analytics` is the analytics workspace (registry key `ai`), which has no per-company switch.

The test suite runs with `all` (`vitest.config.ts`), so the deferred code keeps all its tests. `tests/two-systems.test.ts` switches to the default and back.

## What each layer does with a deferred system

| Layer | Behaviour |
|---|---|
| Menu (`app/app/layout.tsx`, `navSystems`) | Not listed. «العملاء» (the shared customers page) is listed for anyone who works with customers. |
| Workspace (`shell/workspace.tsx`) | The state is `deferred`. Any address under it (`/app/crm/...`) shows one card: «X مؤجّل على منصة لفتة دلوقتي ...» with the way back. It never shows the error screen. |
| Systems catalog (`products/catalog.ts`, `/app/settings/systems`) | Listed under «مش متاح للاختيار دلوقتي» with the state «مؤجّل على المنصة». It cannot be ticked, and `saveSystemsSelection` never writes a row for it. |
| Sign-up | The line that names the systems shown first lists only offered ones. |
| Products in branches (`/app/settings/products`) | Only offered products. |
| Dashboard (`dashboard/adaptive.ts`) | Shows only `open` systems, plus `off` ones for the owner. A deferred system is neither. |
| Search (`search/service.ts`) | Leads, tasks and store orders drop out, because their permissions are gone. Customers are found by whoever may read the customer list (`CUSTOMER_READERS`). The result links to CRM when CRM is open for that person, and to `/app/customers?q=` otherwise. |
| Analytics API and notes | `requireOffered("analytics")` in `GET /api/orgs/:id/analytics` and in `writeNote`, which covers the API and the page form. |
| Expenses and invoice reading | Part of the ERP: `/app/erp/expenses` re-exports the same screens (`app/app/erp/expenses/**`). The old `/app/analytics/documents` address redirects there (`next.config.ts`), so old links keep working in every mode. Same permissions (`expense.record`), same local reading (D-COST-001). |

## Giving roles while a product is closed

A role is a bundle of permissions, and giving one follows the rule for giving a permission: the grantor holds each permission in that place (D-ORG-021). A closed product takes its permissions from everyone, the owner included. So an owner could not give a role that contains them. The receptionist role, for example, contains `crm.*` and `ops.*`.

This was already true on `main` for a company that switched CRM off. Two-system mode made it true for every company.

The fix keeps the rule and checks it against what the grantor would hold if every product were on:

- `Access.held`: the grants before product closing, with denies applied.
- `requireToGive(access, permission, branch)`: used by `addMember`, `addException` and `removeException`.

What the person receives stays closed while the product is closed, because it is removed from everyone. A grantor who was denied a permission still cannot give it. `Access.held` is used only for giving; it never decides what a member may do. Tests: `tests/two-systems.test.ts`, «giving roles while products are closed».

## Bringing a product back

1. The founder records the decision. A deferred product is not shown as working until its own gaps are reviewed. See `docs/drafts/DEFERRED_PRODUCTS.md`.
2. Add its key to `LAFTA_ACTIVE_PRODUCTS`, or change `DEFAULT_OFFERED` in `products/activation.ts` with a test.
3. Companies that never switched it off get it back at once, with their old data. Those that switched it off keep it off.

## Not done here (open)

- Data already in deferred products (open store orders that hold stock, CRM leads, operations tasks) is kept untouched. Whether to close or hand it over is Q-SCOPE-02.
- A customer's history and balance on the shared customers page: Q-CUST-04. The receivables report stays in the ERP's reports.
