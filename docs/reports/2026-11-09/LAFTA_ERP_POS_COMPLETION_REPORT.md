# LAFTA — ERP & POS Stabilization + Completion: Final Report

Date: 2026-11-09 · Repository: `NourElshahawy/lafta-platform` · Requested by Nour

## The short version

- **The electrical shop journey now works end to end.** The flow check ran on a throwaway database: 33 of 34 checks pass. The one that fails is **E-05e**: the owner can approve a purchase order they created themselves. It waits for your decision, because the code has no limit and does not need a second person.
- **On the demo company:** buying, receiving, supplier bills and payments, the cashier, customer orders, invoices, printable receipts and invoices, price changes, 2.5 m of cable, returns, cash and bank protection, reports, branch isolation and company isolation all work.
- **Some parts are built but held back from posting or allowed only within limits, until an accountant decides:**
  - Returns **do not post** for any company yet.
  - Paying more than the cash or bank balance is allowed **only for the owner, with review**.
  - The official ETA e-receipt and e-invoice are **not built**.
- **ERP and POS are not complete in general.** The shop journey is proven, but the open decisions below are still open, so the system is complete within the limits of those decisions.

## What was delivered (PRs, all merged into main after green CI)

| PR | Commit on main | What it contains |
|---|---|---|
| #19 | 5d4cbf3 | Bug fixes (part one of the request):<br>• Branch isolation for sales and purchase lists.<br>• Permission and audit for selling at a different price (`price.override`) and for discounts (`discount.give`).<br>• No double execution for a POS sale, an invoice payment, a supplier payment or a goods receipt, even at the same moment.<br>• POS sales show in the customer's CRM history.<br>• A duplicate supplier bill is refused even when written with different letter case or spaces.<br>• No silent rounding of quantities in the forms. |
| #20 | 3c1b52a | **B. Receipts and invoices:**<br>• A printable POS receipt and invoice, saved as issued, so changing a price or a name later does not change an old document.<br>• Clearly marked "an internal document, not an official e-invoice".<br><br>**C. Price management:**<br>• Changing a sale price needs `price.manage` and a reason.<br>• Every change is kept in a price history.<br>• A new price applies to new sales only, and a cashier cannot get around this through the API. |
| #21 | 5659213 | **D. Fractions:**<br>• Quantities have three decimal places in the database, and each item has a setting for how many fractions it allows (none by default).<br>• 2.5 m × 18 EGP = exactly 45 EGP, with no floating-point maths.<br>• A whole-unit item asked for a fraction is refused with a clear message.<br>• Old data stayed as it was. |
| #22 | 4c08ea0 | **A. Returns:**<br>• From the cashier, from an invoiced customer order, and to a supplier.<br>• Partial or full, always linked to the original document.<br>• Never more than was sold, even with two requests at the same moment.<br>• Item condition: sellable, damaged, or needs inspection.<br>• Steps: draft, then pending review, then approved, then posted.<br>• Approval is separate from posting, and both are separate from paying the refund.<br>• A credit note (CN-) or debit note (DN-) linked to the original.<br>• New reversing entries only.<br>• **Posting is off by default.** |
| #23 | cb7a007 | **E. Cash and bank protection:**<br>• The book balance is kept separate from the real bank balance.<br>• An ordinary employee cannot pay more than the cash or bank balance.<br>• Going over it needs the `payment.overdraw` permission (owner only by default). The payment then goes to review by someone other than the payer, and shows on the dashboard.<br>• The company can switch over-balance payments off for everyone.<br>• A new screen, "الخزنة والبنك". |
| #24 | (this PR) | The demo database upgraded in place, with examples added without deleting anything; the shop flow check updated; this report; and a clear Arabic message instead of a server error when someone opens a screen they have no permission for. |

## Tests and evidence

- `npm test`: **28 files, 170 tests, all pass** on real Postgres (`lafta_test`). No test was deleted, skipped or disabled.
  - Existing tests that paid from empty accounts now enter an opening balance first, through the existing accountant-plus-approval path.
  - The payroll and expenses tests now also check that an accountant is refused when the balance is not enough.
- `npm run typecheck` and `npm run build`: pass.
- **Shop flow check** (`npm run check:shop-flow`, throwaway database `lafta_flow_check`): **33 PASS, 1 FAIL**. Results are in `docs/reports/2026-11-09/electrical-shop-after/` (JSON and MD).
  - The earlier run, before the fixes, is kept for comparison in `docs/reports/2026-11-09/electrical-shop/`: 33 checks, 21 PASS, 7 FAIL, 5 NOT IMPLEMENTED.
- **New tests asked for in the request:**

| Requirement | Where | Status |
|---|---|---|
| Partial return | `tests/returns.test.ts`, flow E-11 | PASS |
| Full return and a repeated return | `tests/returns.test.ts` | PASS |
| Two requests at the same moment (return, sale, payment, receipt, supplier bill, cash balance) | `tests/returns.test.ts`, `tests/flow-fixes.test.ts`, `tests/funds-protection.test.ts`, flow E-02, E-03b, E-03c, E-08, E-11 | PASS |
| Changing a price after an old sale | `tests/prices-documents.test.ts`, flow E-07b | PASS |
| Printing an old document (rebuilt when it predates snapshots) | `tests/prices-documents.test.ts`, flow J-06b, J-08b | PASS |
| Selling 2.5 m | `tests/fractional-quantities.test.ts`, flow E-10 | PASS |
| Balanced entries | Every flow, E-15, and `trialBalance` in the tests | PASS |
| Branch isolation | `tests/flow-fixes.test.ts`, flow E-05b | PASS |
| Company isolation | Each new file has a cross-company case; flow E-06 | PASS |
| Permissions (cashier, branch manager, accountant, owner) | All the new files | PASS |

### The 33 old checks, before and after

| Check | Before | After |
|---|---|---|
| J-05 CRM linked to POS purchases | FAIL | PASS |
| J-06b Printed receipt | NOT IMPLEMENTED | PASS |
| J-08b Printed invoice | NOT IMPLEMENTED | PASS |
| E-03b Same sale twice at the same moment | FAIL | PASS |
| E-03c Same supplier payment twice at the same moment | FAIL | PASS |
| E-05b Branch manager sees another branch's lists | FAIL | PASS |
| E-05d Cashier changes the price or gives a discount through the API | FAIL | PASS |
| E-05e (split out of the old E-05d) Owner approves their own order | — | **FAIL, waiting for a decision** |
| E-07b Changing an item's price | NOT IMPLEMENTED | PASS |
| E-08 Duplicate supplier bill (letter case, spaces) | FAIL | PASS |
| E-10 Fractions (2.5 m) | NOT IMPLEMENTED | PASS |
| E-11 Returns and credit note | NOT IMPLEMENTED | PASS (posting held by the policy) |
| E-16 Paying more than the bank balance | FAIL | PASS (policy for the accountant) |
| The other 20 checks | PASS | PASS |

## Browser test (real screens)

The test ran in Chromium on `next dev`, against a temporary copy of `lafta_demo_shop`. The copy was used so the demo password you have stayed unchanged. The copy was deleted after the test.

**As the demo admin:**
- These pages opened without errors: the dashboard, items, an item's price page with its history (85 → 90 EGP), the cashier, the new POS-2026-000005 receipt (2.5 m of cable, 45 + 6.30 VAT = 51.30 EGP), an old receipt (POS-2026-000001), the invoice INV-2026-000001, the returns list and both returns, the cash and bank screen (the 75 EGP difference with the bank statement shows), purchases, and reports.
- Changing a price without a reason through the real form is refused with the message «اكتب سبب تغيير السعر».
- An approved return has no post button, and the screen explains that posting is stopped until the policy is approved.
- The cash and bank screen at phone width (390 px) has no horizontal scrolling.

**As the cashier** (a password was set only in the temporary copy):
- The cashier screen works.
- The receipt opens.
- There is no field for changing a price.
- The cash and bank screen and the items screen now show «مش قادرين نعرض الصفحة دي… محتاجة صلاحية مش عندك» instead of a server error.

Screenshots are in the session's working folder, not in Git.

## The demo: how to open it

The `lafta_demo_shop` database and its data stayed as they were. What changed:
- Migrations 0016 to 0020 were applied to it.
- Five examples were added: the price change, fractions on the 2 mm cable, the 2.5 m sale, two returns (one approved and not posted, one waiting for review), and a bank statement balance.

The before and after counts show nothing was deleted:

| | Before | After |
|---|---|---|
| Sales | 4 | 5 |
| Journal entries | 16 | 17 |
| Stock moves | 19 | 20 |
| Items | 9 | 9 |
| Invoices | 1 | 1 |
| Purchase orders | 3 | 3 |
| Customers | 3 | 3 |

A second run adds nothing.

1. `npm run demo:setup`: applies new migrations and adds missing examples. It does not delete or rebuild anything.
2. `npm run demo:start`, then open `http://localhost:3000/login`.
3. Email: `demo.admin@lafta-electric.example.com`. The password is the same one you already use; no password is written in this report or in Git. If you forgot it: `npm run demo:password` (it prints a new password once and saves it nowhere).

## What is ready to use now

- Buying, receiving and supplier bills, in part or in full, with no duplicate bills.
- Supplier payments, with a balance check.
- The cashier: sales, discounts and different prices only with the right permission, a shift with a count, a printable receipt, and fractional quantities.
- Customer orders, invoices with their print page, and payments with no duplicates.
- Price changes with history.
- The cash and bank screen: book balance compared with the bank statement, and a review of over-balance payments.
- Branch isolation and company isolation.
- Reports and the trial balance, all matching the stock.

## Built but not allowed to post, or limited, until a decision is taken

| What | What happens today | Who decides |
|---|---|---|
| Returns (E-11) | Can be created, reviewed and approved, but **posting to stock and the books is off for every company** (`return_settings.posting_enabled = false`). | Accountant and Nour: return window, refund method, cost of returned goods, tax treatment, who approves, whether items needing inspection may go back to stock. |
| Paying more than the balance (E-16) | Refused for anyone without `payment.overdraw` (owner only). The owner can go ahead with a reason, and the payment goes to review. The company can switch it off. | Accountant: is it ever acceptable, up to what amount, per company or per drawer, on the book balance or the bank balance, and how often the bank statement is entered. |
| Official ETA e-receipt and e-invoice | Not built. The documents say they are internal. | Accountant; it may need a registered or paid service, so it needs your cost approval (D-COST-001). |
| Approving one's own purchase order (E-05e) | Allowed, with no limit. | You: above what amount is a second person needed? |
| Discount and price limits | The permission alone, with no maximum. | You and the accountant. |
| Fractions | Up to 3 decimals, set per item. | Product decision: per item or per unit. |
| VAT rounding | Per line, half up. | Accountant. |
| Item standard cost, and an "electrical tools" activity in the list | Not built. Cost comes from receipts only. | Product decision. |

All of these are listed in `docs/product/LAFTA_OPEN_QUESTIONS.md` (Q-ERP-01 to Q-ERP-04) and in the README.

## Commitments kept

- No paid service and no new external API (D-COST-001).
- No production deploy.
- No real data deleted, and the demo was not rebuilt.
- No password in GitHub, in a PR or in this report.
- No third-party code was copied.
- No test was deleted or disabled.
- Every company table has row-level security (RLS) ENABLE and FORCE.
- Posted entries are never edited.
