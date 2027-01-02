-- V195: What was bought for a sales order (docs/architecture/adr/ADR-115-purchase-from-order.md). A new table only. A row is one
-- item of one request, put on one draft purchase order; rows are never changed or deleted. The purchase order, the supplier and
-- the item are kept by id only, as they belong to other modules.
CREATE TABLE sales_order_purchase (
    link_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    sales_order_id varchar(50) NOT NULL REFERENCES sales_order(sales_order_id),
    request_id varchar(100) NOT NULL,
    purchase_order_id varchar(50) NOT NULL,
    supplier_id varchar(50) NOT NULL,
    item_id varchar(50) NOT NULL,
    quantity numeric(14, 4) NOT NULL CHECK (quantity > 0),
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT uq_sales_order_purchase_request UNIQUE (sales_order_id, request_id, item_id)
);
