-- V147: The demand a work order is made for (docs/architecture/adr/ADR-055-order-to-plan.md decision 2), such as a sales order
-- line. Kept by id with no foreign key, as other modules' rows are (ADR-049 decision 1); both are set or neither. Existing work
-- orders have none.
ALTER TABLE work_order ADD COLUMN demand_type varchar(30);
ALTER TABLE work_order ADD COLUMN demand_id varchar(50);
ALTER TABLE work_order ADD CONSTRAINT ck_work_order_demand CHECK (
    (demand_type IS NULL AND demand_id IS NULL)
    OR (demand_type IN ('sales_order_line') AND demand_id IS NOT NULL));
CREATE INDEX ix_work_order_demand ON work_order(project_id, demand_type, demand_id) WHERE demand_type IS NOT NULL;
