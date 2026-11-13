# LAFTA — Architecture note for D-UX-ADAPT-001 (2026-11-09)

**Status:** the principle is CONFIRMED. The ranking rules, widget set and look below are code defaults and stay PROPOSED (Q-UX-03, Q-UX-05, Q-UX-07).

## Layers, in order

`company chosen → branches the viewer may see (or the one they picked) → products switched on → effective permissions and role → primary / secondary activities → what is shown first`

- **Hard gates:** permissions (with branch scope) and product on/off. They come from `loadAccess` on every request; a product that is off removes its permissions there, so the dashboard, menu, search and API all lose it at once.
- **Soft order:** activities only reorder products and actions and decide which setup hint is worth showing. They never add or remove access, never switch a product on or off, and never hide a product the viewer may open.
- The plan is computed by a pure function, `planDashboard()` in `src/modules/dashboard/adaptive.ts`, from inputs the page already loads under row-level security. It reads no data itself, so it cannot widen what a query returns.

## Data protection

- Every figure still comes from a service that checks the permission and branch scope (`todaySummary`, `branchComparison`, `attentionItems`, `listRegisters`, `recentSales`). The dashboard does not run wider queries than those services.
- Quick actions are filtered by permission first, then ordered. A quick action never leads to a page the viewer cannot open.
- The LAFTA operator console is not part of the company app and is not built (Q-UX-02).

## States kept apart

- **No activity yet** (nothing recorded today) is said in words, not shown as a bare zero.
- **Needs setup** (switched on, but its first step is missing) is not the same as **off** (the company switched it off) or **no access** (the viewer has no permission there).
- The age of the numbers is shown ("آخر تحديث").

## Explicit non-decisions

- No saved layouts, drag and drop, or widget catalogue (Q-UX-06, DEFERRED).
- The activity → product map is a starting list in code (Q-UX-07).
- No change to permissions, plans, prices, accounting or product availability.
