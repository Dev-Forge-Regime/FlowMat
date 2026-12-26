-- Pages of inspections, defects, nonconformities and warehouse tasks, newest first by (time, id), a project at a time
-- (docs/architecture/adr/ADR-103-list-paging.md).
CREATE INDEX idx_quality_inspection_page ON quality_inspection (project_id, inspected_at, inspection_id);
CREATE INDEX idx_defect_log_page ON defect_log (project_id, logged_at, defect_log_id);
CREATE INDEX idx_nonconformity_page ON nonconformity (project_id, raised_at, nonconformity_id);
CREATE INDEX idx_warehouse_task_page ON warehouse_task (project_id, created_at, task_id);
