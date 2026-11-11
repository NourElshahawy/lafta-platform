# LAFTA — Architecture note: the platform operator domain (2026-11-11)

Decision: D-PLATFORM-CONSOLE-001 (a console for whoever runs LAFTA, separate from the company dashboard). Scope beyond reading is open (Q-UX-02, Q-PLAT-01).

## Two authorization domains

| | Company domain | Platform domain |
|---|---|---|
| Who | a member of a company (roles, exceptions) | a row in `platform_operators` |
| Granted by | the company's own administrators, in the app | the database owner only, with `scripts/platform-operator.ts` |
| Context | `withOrg(user, org)` sets `app.org_id`; RLS shows that company | `withUser(user)`; no organization; RLS shows no company rows |
| Reads | services under `src/modules/*` | three `SECURITY DEFINER` functions (migration 0027) |

Neither gives the other. A company owner is not an operator; an operator who is not a member of a company is refused by `withOrg` like any stranger.

## Why the app cannot make an operator

The app role has no privilege on `platform_operators` or `platform_audit` (not even SELECT). It can only execute:

- `app_is_platform_operator()`: true when `app.user_id` names an active operator;
- `platform_snapshot()`: refuses non-operators, then returns one JSON document of counts and company metadata;
- `platform_log(action, detail)` and `platform_audit_recent(n)`: write and read the audit as the signed-in operator only.

So no screen, API route, sign-up field or SQL injection through the app role can add an operator, forge an audit row for someone else, or delete one.

## How the snapshot reads across companies without weakening isolation

Every company table keeps `ENABLE` + `FORCE ROW LEVEL SECURITY`. Eight tables gain one extra policy:

```sql
CREATE POLICY platform_owner_read ON <table> FOR SELECT TO lafta_owner
  USING (current_setting('app.platform_read', true) = 'on');
```

- It names `lafta_owner` only, so it never applies to the app role.
- It is true only while `platform_snapshot()` has set `app.platform_read` for its own query; the function clears it before returning. Outside the function the table owner still sees no company rows without an organization set (`tests/tenant-isolation.test.ts` is unchanged and passes).
- The function selects aggregates and metadata. It must never select a customer, an amount of money, a document, a message body or a person's name other than the company's own name. `tests/platform-operator.test.tsx` seeds such data and asserts none of it appears.

## Rules for extending it

1. A new figure goes into `platform_snapshot()` as a count or a flag, with a test that seeded private data does not leak.
2. No action on a company (suspend, delete, change plan, impersonate, read its records) without a recorded decision; each would need its own function, its own audit action and its own tests.
3. The console never switches a paid service on; it only reports the server's settings.
4. Naming an operator in production needs the policy in Q-PLAT-01 (who, review, second factor).
