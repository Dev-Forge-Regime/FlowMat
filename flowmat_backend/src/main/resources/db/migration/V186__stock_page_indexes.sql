-- Pages of stock records, oldest first, and of LOTs, newest first, by (created_at, id), a project at a time
-- (docs/architecture/adr/ADR-103-list-paging.md).
CREATE INDEX idx_inventory_page ON inventory (project_id, created_at, inventory_id);
CREATE INDEX idx_lot_master_page ON lot_master (project_id, created_at, lot_id);
