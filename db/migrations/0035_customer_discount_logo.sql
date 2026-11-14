-- ERP phase 2, slice F: a customer's fixed discount, and the shop's logo on its documents.
--
-- customers.discount_bp        a standing discount the owner gives one customer, in basis points
--                              (500 = 5%). It comes off every line of that customer's cashier
--                              sales, before tax. Set by whoever manages prices; the cashier
--                              does not choose it and needs no right to give it.
-- pos_sales.customer_discount_bp  the rate that was applied to a sale, kept with the sale: a
--                              later change of the customer's discount does not rewrite it.
-- organizations.logo           an optional small picture (PNG, JPEG or WebP as a data URL, kept
--                              in the company's own row) shown at the head of its printed
--                              documents. No SVG (it can carry scripts) and no outside storage.
ALTER TABLE customers ADD COLUMN discount_bp integer NOT NULL DEFAULT 0 CHECK (discount_bp BETWEEN 0 AND 10000);
ALTER TABLE pos_sales ADD COLUMN customer_discount_bp integer NOT NULL DEFAULT 0 CHECK (customer_discount_bp BETWEEN 0 AND 10000);
ALTER TABLE organizations ADD COLUMN logo text
  CHECK (logo IS NULL OR (length(logo) <= 280000 AND logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$'));
