-- V198: A due date for each line of a sales order, and dates moved after the order was confirmed, with the reason
-- (docs/architecture/adr/ADR-120-order-line-due-dates.md). An empty line date follows the order's, as every line written before does.
-- A change without a line is the order's own date; rows are never changed.
ALTER TABLE sales_order_line ADD COLUMN due_date date;

CREATE TABLE sales_order_date_change (
    change_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    sales_order_id varchar(50) NOT NULL REFERENCES sales_order(sales_order_id),
    line_id varchar(50) REFERENCES sales_order_line(line_id),
    previous_date date,
    due_date date,
    reason varchar(500) NOT NULL,
    changed_by varchar(50) NOT NULL,
    changed_at timestamptz NOT NULL,
    CONSTRAINT ck_sales_order_date_change CHECK (previous_date IS DISTINCT FROM due_date)
);
CREATE INDEX ix_sales_order_date_change_order ON sales_order_date_change(sales_order_id, changed_at);
