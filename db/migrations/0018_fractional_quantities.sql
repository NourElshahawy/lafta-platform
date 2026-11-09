-- Fractional quantities: 2.5 m of cable in stock, purchases, sales, quotes,
-- cashier sales and invoices.
--
-- Quantities become numeric(14,3). Every existing whole number stays exactly
-- the same value (5 becomes 5.000), so no old record changes meaning. Money
-- columns stay whole piasters; the app computes line amounts from the
-- quantity in thousandths with exact integer math.
--
-- Each item says how many decimals it accepts (qty_decimals). Every item,
-- old and new, starts at 0 = whole units only, so nothing changes until
-- someone allows decimals on an item such as cable sold by the meter. The
-- maximum of 3 decimals is a temporary value until the decimals per unit
-- are decided (see docs).
--
-- The online store, recipes, manufacturing orders and maintenance parts keep
-- whole quantities for now.

ALTER TABLE items ADD COLUMN qty_decimals smallint NOT NULL DEFAULT 0 CHECK (qty_decimals BETWEEN 0 AND 3);
ALTER TABLE items ALTER COLUMN reorder_level TYPE numeric(14,3);

ALTER TABLE stock_levels ALTER COLUMN qty TYPE numeric(14,3), ALTER COLUMN reserved TYPE numeric(14,3);
ALTER TABLE stock_levels ALTER COLUMN qty SET DEFAULT 0, ALTER COLUMN reserved SET DEFAULT 0;
ALTER TABLE stock_moves ALTER COLUMN qty TYPE numeric(14,3);

ALTER TABLE purchase_order_lines
  ALTER COLUMN qty TYPE numeric(14,3),
  ALTER COLUMN received_qty TYPE numeric(14,3),
  ALTER COLUMN billed_qty TYPE numeric(14,3);
ALTER TABLE goods_receipt_lines ALTER COLUMN qty TYPE numeric(14,3);
ALTER TABLE vendor_bill_lines ALTER COLUMN qty TYPE numeric(14,3);
ALTER TABLE sales_order_lines ALTER COLUMN qty TYPE numeric(14,3);
ALTER TABLE pos_sale_lines ALTER COLUMN qty TYPE numeric(14,3);
ALTER TABLE invoice_lines ALTER COLUMN quantity TYPE numeric(14,3);

-- A line's amount is qty × price rounded to the piaster, as the app computes it.
ALTER TABLE pos_sale_lines DROP CONSTRAINT pos_sale_lines_check;
ALTER TABLE pos_sale_lines ADD CONSTRAINT pos_sale_lines_check CHECK (discount <= round(unit_price * qty));
