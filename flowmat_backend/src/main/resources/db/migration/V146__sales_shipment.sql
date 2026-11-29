-- V146: Shipments of confirmed sales orders (docs/architecture/adr/ADR-054-sales-shipments.md). A shipment sends lines of one
-- order from stock records; stock goes down through inventory's public command only, one issue per shipment line. The stock
-- record is kept by id with its place and LOT number as they were (no foreign key, ADR-049 decision 1). A shipment is cancelled,
-- never deleted; cancelling reverses its issues. The request id makes a repeated request answer the shipment it already made.
CREATE TABLE sales_shipment (
    shipment_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    sales_order_id varchar(50) NOT NULL REFERENCES sales_order(sales_order_id),
    shipment_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('shipped', 'cancelled')),
    shipped_on date NOT NULL,
    note varchar(500),
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_sales_shipment_number UNIQUE (project_id, shipment_number),
    CONSTRAINT uq_sales_shipment_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_sales_shipment_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_sales_shipment_order ON sales_shipment(sales_order_id);

CREATE TABLE sales_shipment_line (
    line_id varchar(50) PRIMARY KEY,
    shipment_id varchar(50) NOT NULL REFERENCES sales_shipment(shipment_id),
    line_no integer NOT NULL CHECK (line_no > 0),
    order_line_id varchar(50) NOT NULL REFERENCES sales_order_line(line_id),
    item_id varchar(50) NOT NULL,
    item_code varchar(50) NOT NULL,
    item_name varchar(100) NOT NULL,
    unit_code varchar(30),
    inventory_id varchar(50) NOT NULL,
    lot_id varchar(50),
    lot_no varchar(100),
    location varchar(100),
    quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
    unit_price numeric(14,4) NOT NULL CHECK (unit_price >= 0),
    CONSTRAINT uq_sales_shipment_line UNIQUE (shipment_id, line_no)
);
CREATE INDEX ix_sales_shipment_line_order_line ON sales_shipment_line(order_line_id);
