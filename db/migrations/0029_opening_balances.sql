-- Opening balances (independent test of phase 1, 2026-11-14; Q-OPENING-ENTRY-01).
--
-- Stock a shop already owned when it started on LAFTA was recorded as a stock count, whose
-- difference credits «فروقات الجرد» (5103), an expense account: the whole opening stock showed
-- as a gain of the first period. Opening stock is not income. It is an asset the business had
-- before its books here began, so its other side is equity (what the owner put in), not the
-- income statement.
--
-- This adds one equity account, «أرصدة افتتاحية» (3102), to every company. It is a holding
-- account: the accountant may later move its balance to «رأس المال» (3101) or to a supplier
-- balance with one journal entry. Which final account is right is a recorded open decision.
--
-- Entries already posted are NOT changed here (a posted entry is never edited, only reversed).
-- A company that has 3102 under another name keeps its own account (no overwrite).
ALTER TABLE accounts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;

INSERT INTO accounts (org_id, code, name_ar, name_en, type)
SELECT o.id, '3102', 'أرصدة افتتاحية', 'Opening balances', 'equity'
  FROM organizations o
ON CONFLICT (org_id, code) DO NOTHING;

ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
