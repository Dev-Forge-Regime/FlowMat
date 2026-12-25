-- Pages of customer and supplier payments read newest first by (created_at, id), a project at a time
-- (docs/architecture/adr/ADR-103-list-paging.md).
CREATE INDEX idx_customer_payment_page ON customer_payment (project_id, created_at, payment_id);
CREATE INDEX idx_supplier_payment_page ON supplier_payment (project_id, created_at, payment_id);
