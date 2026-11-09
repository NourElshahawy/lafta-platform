# LAFTA — Adaptive company dashboard (D-UX-ADAPT-001) — test evidence, 2026-11-09

**Decision:** D-UX-ADAPT-001, CONFIRMED by the founder on 2026-11-09 as a principle. The look, widget order and ranking rules below are **code defaults, not approved** (Q-UX-03, Q-UX-05, Q-UX-07). Source package: `LAFTA_ADAPTIVE_DASHBOARD_CHECKPOINT_SOURCE.md`.

## What changed

| Area | Before (main after PR #29) | After |
|---|---|---|
| Setup hint | "Booking is missing a step" for every company with booking on, including the electrical shop | One hint only, for the main product of the primary activity (retail: first item; salon / clinic / services: booking), shown only to someone who can do that step. Other products say "محتاج إعداد" on their tile. |
| Figures | Revenue, collected, bookings (a bare ٠ for the shop), month | Revenue and collected, written as "مفيش لسه" when nothing is recorded; bookings only when booking fits the company or there are bookings today; low-stock count when ERP fits; month revenue only for company-wide report permission, labelled "كل الشركة" |
| First actions | Cashier only: all quick actions as equal buttons | Everyone: up to three actions ordered by role, then activity, the rest under "كمان" |
| Cashier | Buttons for sale, booking, lead, incident | A till card: shift open or not, "بيع جديد" / "افتح الوردية", latest five receipts (number, time, cash/card, no amounts); other actions under "حاجات تانية"; alert amounts hidden |
| Branch table | Shown with one row for a branch manager | Shown only with two or more branches; a zero month says "مفيش" |
| Products | "المنتجات", eight equal tiles, "أول مسار متاح" on most | "أنظمة الشركة", ordered by activity fit, state "مفعّل / محتاج إعداد / غير مفعّل", maturity as a quiet line; products that are off are one line for the owner |
| Menu | Same order for every company; "أول مسار" pills; no close button on phone; off products always listed | Same order as the dashboard; no pills; "اقفل ✕" on phone; off products folded for the owner |
| Alerts | Unpaid invoices linked to bookings even for an accountant who cannot open bookings; "manual entries" linked to "#" | Linked to a page the member can open (bookings, receivables report, or sales), or no link |
| Names | "المنتجات" in menu, settings; store tab "المنتجات" | "أنظمة الشركة"; store tab "منتجات المتجر"; ERP keeps "الأصناف" (Q-UX-08) |

No permission, plan, price, accounting rule, product availability or paid service changed. No new table or migration.

## Tests

- `npm test`: 216 before → **231 pass** after (15 new in `tests/adaptive-dashboard.test.ts`: 9 rules + 6 on the database).
- New database cases: branch manager sees only their branch in branches, comparison, today's figures and alerts, and asking for another branch is refused; unpaid-invoice alert never links to a page the member cannot open; a product switched off leaves members' dashboards and shows as off to the owner only, with no setup hint; changing activities changes order but not one permission; a company with no branch works and a two-company owner gets each company's own activities and branches; a cashier gets the till, only allowed actions, and is refused today's company figures.

## Browser trial (copy `lafta_demo_adapt`, dropped after)

Copy of `lafta_demo_shop` (never written to) plus a salon company (30 days of demo data), the demo owner added to it, and a company with no branch. Four accounts, desktop 1440×900 and iPhone 13.

| Check | Before | After |
|---|---|---|
| Booking setup hint on the electrical shop (owner, branch manager) | shown | not shown |
| Booking setup hint, salon (booking ready) / company with no branch (services, booking not set up) | not shown / shown | not shown / shown |
| Branch manager: other branch name on dashboard | PASS | PASS |
| Cashier: money amounts on dashboard | **FAIL** (unpaid amount) | PASS |
| Every dashboard link opens for the role (owner, manager, cashier, accountant) | accountant **FAIL** (bookings link) | PASS (15 / 11 / 10 / 7 links) |
| Every quick action opens | PASS | PASS |
| Salon and no-branch dashboards free of shop data | PASS | PASS |
| No-branch company: no branch picker, dashboard works | PASS | PASS |
| Phone: no horizontal scroll (4 roles) | PASS | PASS |
| Phone: menu has a close button (4 roles) | **FAIL** | PASS |

Totals: before 6 FAIL; after 0 FAIL. Screenshots: `/mnt/project-files/reports/2026-11-09/adaptive-dashboard/{before,after}/`.

Not re-run in the browser this time (covered by tests and the PR #29 trial): direct URL to a closed page, a product switched off.

## Still open

Q-UX-03 (final look), Q-UX-05 (weight of secondary activities, owner override), Q-UX-06 (customization, deferred), Q-UX-07 (activity → product map), Q-UX-08 (names), and unchanged Q-UX-01, Q-UX-02, Q-UX-04. Noted: the analytics report is company-wide for anyone with `reports.view` in any branch (pre-existing); the dashboard now shows month revenue only to company-wide holders, the analytics page itself is unchanged.
