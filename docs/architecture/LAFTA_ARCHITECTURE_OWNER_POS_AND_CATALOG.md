# The owner-operated point of sale, the ERP workspace and the systems catalog

Status: built on 2026-11-11/12 after the founder's checkpoint (D-POS-OWNER-001, D-POS-NOCRM-001, D-ERP-SCOPE-001, D-SYSTEMS-CATALOG-001, D-UX-BACKOFFICE-001). Implementation choices are PROPOSED (Q-POS-01 to 03, Q-SYS-01, Q-SYS-02).

## Why a solo owner could not sell (root cause)

The founder's company (Navalux) was created at sign-up **without a branch name**. Branches are optional (D-ORG-005), and a company's first warehouse is made with its first branch. So the company had no warehouse.

The cashier page then showed "مفيش كاشير لسه. ضيف واحد واربطه بالمخزن اللي بيبيع منه", but the form that adds a register was rendered only when `canManage && warehouses.length > 0`. With no warehouse the form was not there: a message telling the owner to add something, and no way to add it. No guard in the service refused the owner; the screen had no path.

Two things made it worse: the register was called "كاشير", which reads as a person to hire; and the ERP's twelve sections were one row of tabs that scrolled sideways.

Nothing in permissions was wrong: the owner holds `pos.sell` and `pos.manage`. No permission was added or widened for the owner.

## The model, unchanged

```
branch ──< warehouse ──< register (pos_registers: a till, not a person)
                              └──< session (pos_sessions.opened_by = the user who opened it)
                                        └──< sale (pos_sales.created_by = the user who sold)
```

- A register belongs to a warehouse and so to a branch. `pos.manage` in that branch creates it; `pos.sell` in that branch opens a shift and sells. The owner holds both everywhere.
- A sale takes stock from the register's warehouse (`stockOut`, which refuses to go below zero), posts its journal entry, and keeps a fixed copy of the receipt. All of that is as it was.
- No migration was needed.

## One step to a point of sale

`setupPointOfSale(tx, ctx, { registerName, warehouseId?, placeName? })`:

1. A warehouse was chosen, or exactly one exists → use it.
2. No warehouse at all → `placeName` is required; `createBranch()` records the place as the company's first branch (needs `branches.manage`, counts against the plan, audited) and, as it always did, makes the first warehouse.
3. `createRegister()` (needs `pos.manage` in that branch, audited).

One transaction: if any part is refused, nothing is left behind. It creates no member, stock, price, opening cash or journal entry. The screen says exactly what will be recorded before the owner presses.

Why a branch and not a branch-less warehouse: every permission check for stock and selling is by branch (`can(access, permission, branchId)`), and `warehouses.branch_id` and `pos_registers.branch_id` are NOT NULL. Allowing a place without a branch would touch the permission kernel and the schema. Recording the one real place as the first branch keeps every invariant; whether that is the right long-term model is Q-POS-01.

## The cashier page, step by step

`posReadiness()` and `registerStock()` give the page what it needs with the person's own access (counts and available quantities only, never costs):

| State | What the page shows |
|---|---|
| No register, owner | «جهّز نقطة البيع»: one form (the place's name only when there is no warehouse) |
| No register, not allowed | Who can do it |
| No items | «أضف أول صنف» |
| Items, no stock | «أدخل رصيد المخزون» → the stock count, now headed «رصيد أول المدة والجرد» |
| Register closed | «ابدأ البيع» (opens the shift in the person's own name) |
| Shift open | The sale form; each item shows its price and how many are available |

After a sale the page goes to the receipt. Errors come back to the cashier with their reason (for example not enough stock).

## Customers without CRM

`customers` is one company table used by bookings, the cashier, sales orders, the store and CRM. A sale's `customer_id` was always optional. What changed: `createCustomer` needed `booking.manage`, so with the booking product off nobody could record a customer; it now accepts any of `CUSTOMER_WRITERS` (`booking.manage`, `crm.manage`, `pos.sell`, `sales.manage`). Recording a customer inserts one row in `customers` and nothing else: no `crm_leads` row, no message. Switching CRM on later shows the same record once.

## ERP sections

`registry.ts` links carry an optional `groupAr`. `shell/workspace.tsx` draws a grouped workspace as a side list (wide) or one `<details>` menu (narrow) and keeps plain tabs for small workspaces. The list is `visibleLinks()` as before, so a cashier sees «البيع والكاشير» only. Routes, permissions and page checks are unchanged (asserted in `tests/solo-owner.test.ts`).

## The systems catalog

`buildCatalog()` is a pure function: the registry's systems (state = the registry's own maturity; notes = its own list of gaps), the paid services from `cost-policy.ts` (locked unless approved on the server; never selectable here), and a short list of planned items. `saveSystemsSelection()` needs `org.manage`, writes one `product_directory` row per product through `setProductEnabled` (audited), and skips rows that would not change. `systemsChosen()` is "this company has any row".

- Sign-up now lands on `/app/settings/systems?welcome=1`. Ticks there are a suggestion from the company's activity. Saving switches the rest off (their data is kept); "keep everything on" changes nothing.
- The side menu lists only open systems (as before) and gives the owner «استكشف الأنظمة» with the number that are off.
- A member without `org.manage` gets no catalog: the page lists the systems open to them.
- The first-run guide marks its first step done once a choice exists, but a missing choice never brings the guide back for an older company.

## What was deliberately not done

- No new permission, role or default for anyone; no change to tax, returns, payroll or approval rules.
- No automatic stock, price, cash balance, customer or employee.
- No external payment: «كارت» on the cashier is a recording of how the customer paid.
- No change to how a new company's products default (all on); see Q-SYS-01.
