-- V201: What customers owed and what was owed to suppliers before the company moved in
-- (docs/architecture/adr/ADR-126-opening-balances.md). An opening balance is an invoice with no lines, so money is put on it, it
-- ages and it can be cancelled as any other; `opening` keeps it out of sales, purchases and tax. Two columns on sales_invoice and
-- one on purchase_invoice, whose supplier_invoice_number already holds the old document's number. Existing rows are not opening.
ALTER TABLE sales_invoice ADD COLUMN opening boolean NOT NULL DEFAULT false;
ALTER TABLE sales_invoice ADD COLUMN opening_reference varchar(50);
ALTER TABLE purchase_invoice ADD COLUMN opening boolean NOT NULL DEFAULT false;
