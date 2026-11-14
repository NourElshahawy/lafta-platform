-- The simple shop (founder direction of 2026-11-14, checkpoint V5).
--
-- 1. VAT registration status of a company (ERP-TAX-STATUS-2026-11-14, CONFIRMED need):
--      unknown         not answered yet: no sale document is issued until the owner answers
--      not_registered  the company charges no VAT: its sales carry no tax, whatever an item's rate says
--      registered      the item's (or service's) own rate applies, as before
--    This is NOT a zero rate and NOT an exemption: those belong to goods of a registered company.
--    Every company starts as unknown, the ones that existed before this migration too: documents
--    that carry tax do not prove a registration (founder, 2026-11-14). Their issued documents are
--    not touched; the owner answers once before the next sale document.
--    The exact legal treatment needs a tax adviser's review before real invoicing (Q-TAX-01).
-- 2. A reference purchase price on an item: what the shop usually buys it for. It only shows an
--    expected price difference. It is never the stock's cost: that comes from receipts and counts.
ALTER TABLE organizations ADD COLUMN vat_status text NOT NULL DEFAULT 'unknown'
  CHECK (vat_status IN ('unknown', 'not_registered', 'registered'));
ALTER TABLE organizations ADD COLUMN vat_status_changed_at timestamptz;

ALTER TABLE items ADD COLUMN ref_cost bigint CHECK (ref_cost IS NULL OR ref_cost >= 0);
