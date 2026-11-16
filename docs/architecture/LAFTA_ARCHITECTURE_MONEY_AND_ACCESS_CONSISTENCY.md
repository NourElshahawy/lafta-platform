# Money and access consistency (ERP phase 2, accepted 2026-11-16)

Status: CONFIRMED by the acceptance of phase 2 (D-P2-ACCEPT-001). The details and the review history are in the phase 2 sections of `docs/product/LAFTA_DECISIONS_LOG.md`. Limits that are still proposals are in `docs/product/LAFTA_OPEN_QUESTIONS.md` (Q-ACCESS-WAIT-01, Q-ACCESS-TIME-01).

## 1. The decision point (`src/server/kernel/authorize.ts`)

Every transaction that moves money or stock, asks for, decides or runs a manager's approval, or changes access calls `authorize(tx, ctx, mode)` first:

1. **Lock:** the company's access lock, shared to operate, exclusive to change access, held to COMMIT.
2. **Time:** the decision time from the clock after the lock (`app_decision_time()`), never `now()`.
3. **Access:** the member's access read at that time; every check after it reads it.

A change of access and an operation past its point never overlap. What expired before the point never counts. Every writer of an access table (`role_assignments`, `role_permissions`, `permission_exceptions`, `memberships`, `product_directory`) takes the lock in a statement trigger before touching a row (migration 0048). A transaction that operated may not change access. The wait is bounded (`LAFTA_ACCESS_WAIT_MS`, `503 access_busy`).

## 2. Lock order (`src/server/kernel/lock-order.ts`)

access → request keys → document → invoice → payment → transfer → shift → credit → funds → stock → number, ascending keys within a level. A shared lock comes after the permission check of its own operation (a lock may name it with `after`). Outside production the order is checked at run time by the test suite; in production it is the same code.

## 3. Money documents at COMMIT

Each money document (receipt, payment, reversal, refund, return, correction) has ONE problem function in the database. Deferred constraint triggers refuse an inconsistent document at COMMIT, and the report view `money_back_inconsistencies` lists old rows by the same function, so the service, the database and the report cannot disagree. Old rows are listed, never corrected.

## 4. What is not covered

- A writer that locks an access row with `SELECT … FOR UPDATE` before writing it, outside the services, can meet a deadlock (`40P01`, detected by PostgreSQL; nothing written wrong).
- Reads and screens do not take the point; they are advisory.
- Waits were measured on the development machine only.
