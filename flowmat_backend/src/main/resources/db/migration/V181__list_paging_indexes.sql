-- Pages of sales orders and of sales and purchase invoices read newest first by (created_at, id), a project at a time
-- (docs/architecture/adr/ADR-103-list-paging.md). Without these a page reads and sorts every document of the project.
CREATE INDEX idx_sales_order_page ON sales_order (project_id, created_at, sales_order_id);
CREATE INDEX idx_sales_invoice_page ON sales_invoice (project_id, created_at, invoice_id);
CREATE INDEX idx_purchase_invoice_page ON purchase_invoice (project_id, created_at, invoice_id);
