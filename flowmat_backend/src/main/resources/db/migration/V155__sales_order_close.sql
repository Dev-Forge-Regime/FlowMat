-- V155: Closing a sales order that will not ship in full (docs/architecture/adr/ADR-067-sales-order-close.md). A confirmed order
-- becomes closed with a reason, and the rest of it is given up: it no longer ships, plans or holds stock. Reopening it makes it
-- confirmed again. Existing orders are not closed; the new columns are empty for them.
ALTER TABLE sales_order DROP CONSTRAINT sales_order_status_check;
ALTER TABLE sales_order ADD CONSTRAINT sales_order_status_check CHECK (status IN ('quote', 'confirmed', 'closed', 'cancelled'));
ALTER TABLE sales_order ADD COLUMN closed_by varchar(50);
ALTER TABLE sales_order ADD COLUMN closed_at timestamptz;
ALTER TABLE sales_order ADD COLUMN close_reason varchar(500);
ALTER TABLE sales_order ADD CONSTRAINT ck_sales_order_closed CHECK (status <> 'closed' OR (closed_at IS NOT NULL AND close_reason IS NOT NULL));
