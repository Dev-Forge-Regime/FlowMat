-- V157: Customer returns of shipped stock (docs/architecture/adr/ADR-069-sales-returns.md). A return takes part of one shipment
-- line back into stock through inventory's public receipt command, with its LOT number and a place; when the customer wants it
-- again, the quantity is left to ship once more. The stock record is kept by id with its place as it was (no foreign key,
-- ADR-049 decision 1). A return is cancelled, never deleted; cancelling reverses its receipt.
CREATE TABLE sales_return (
    return_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    sales_order_id varchar(50) NOT NULL REFERENCES sales_order(sales_order_id),
    shipment_id varchar(50) NOT NULL REFERENCES sales_shipment(shipment_id),
    shipment_line_id varchar(50) NOT NULL REFERENCES sales_shipment_line(line_id),
    order_line_id varchar(50) NOT NULL REFERENCES sales_order_line(line_id),
    return_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('returned', 'cancelled')),
    item_id varchar(50) NOT NULL,
    inventory_id varchar(50) NOT NULL,
    lot_no varchar(100),
    location varchar(100),
    quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
    replace_yn varchar(1) NOT NULL CHECK (replace_yn IN ('Y', 'N')),
    returned_on date NOT NULL,
    reason varchar(500) NOT NULL,
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_sales_return_number UNIQUE (project_id, return_number),
    CONSTRAINT uq_sales_return_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_sales_return_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_sales_return_order ON sales_return(sales_order_id);
CREATE INDEX ix_sales_return_shipment_line ON sales_return(shipment_line_id);
