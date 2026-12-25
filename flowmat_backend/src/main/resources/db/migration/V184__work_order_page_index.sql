-- Pages of work orders read newest first by (created_at, id), a project at a time (docs/architecture/adr/ADR-103-list-paging.md).
CREATE INDEX idx_work_order_page ON work_order (project_id, created_at, work_order_id);
