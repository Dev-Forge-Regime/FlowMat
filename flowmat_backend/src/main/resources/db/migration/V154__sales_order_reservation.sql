-- V154: Stock held for a sales order line (docs/architecture/adr/ADR-066-sales-order-reservations.md), such as the LOT its work
-- order made. One row per order line and stock record; the stock is held through inventory's public command only (reserve and
-- release movements referencing the row), and the row keeps how much it held, how much its shipments took and how much was
-- released, so what it still holds is the difference. The stock record is kept by id with its place and LOT number as they
-- were (no foreign key, ADR-049 decision 1).
CREATE TABLE sales_order_reservation (
    reservation_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    sales_order_id varchar(50) NOT NULL REFERENCES sales_order(sales_order_id),
    order_line_id varchar(50) NOT NULL REFERENCES sales_order_line(line_id),
    item_id varchar(50) NOT NULL,
    inventory_id varchar(50) NOT NULL,
    lot_id varchar(50),
    lot_no varchar(100),
    location varchar(100),
    reserved_quantity numeric(14,4) NOT NULL CHECK (reserved_quantity > 0),
    shipped_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (shipped_quantity >= 0),
    released_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (released_quantity >= 0),
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT uq_sales_order_reservation UNIQUE (order_line_id, inventory_id),
    CONSTRAINT ck_sales_order_reservation_held CHECK (shipped_quantity + released_quantity <= reserved_quantity)
);
CREATE INDEX ix_sales_order_reservation_order ON sales_order_reservation(sales_order_id);

-- A reservation request already answered: the same request id answers the order as it is, so a repeat holds no more stock.
CREATE TABLE sales_order_reservation_request (
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    request_id varchar(100) NOT NULL,
    sales_order_id varchar(50) NOT NULL REFERENCES sales_order(sales_order_id),
    created_at timestamptz NOT NULL,
    PRIMARY KEY (project_id, request_id)
);

-- What a shipment line took from the line's reservation on that stock record; cancelling the shipment gives it back.
ALTER TABLE sales_shipment_line ADD COLUMN reservation_id varchar(50) REFERENCES sales_order_reservation(reservation_id);
ALTER TABLE sales_shipment_line ADD COLUMN reserved_quantity numeric(14,4) NOT NULL DEFAULT 0;
ALTER TABLE sales_shipment_line ADD CONSTRAINT ck_sales_shipment_line_reserved CHECK (
    reserved_quantity >= 0 AND reserved_quantity <= quantity AND (reservation_id IS NOT NULL OR reserved_quantity = 0));
