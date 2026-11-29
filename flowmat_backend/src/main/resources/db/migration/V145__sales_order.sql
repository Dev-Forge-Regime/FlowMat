-- V145: Quotes and sales orders (docs/architecture/adr/ADR-053-sales-orders.md). One document starts as a quote, which can be
-- changed, and becomes a confirmed order under the same number; either can be cancelled with a reason. The customer is a
-- partner kept by id with the name it had (no foreign key, ADR-049 decision 1); the lines keep the item's code, name and unit
-- as they were. Shipping states come with E3.
CREATE TABLE sales_order (
    sales_order_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    order_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('quote', 'confirmed', 'cancelled')),
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    customer_reference varchar(50),
    order_date date NOT NULL,
    due_date date CHECK (due_date IS NULL OR due_date >= order_date),
    note varchar(500),
    version bigint NOT NULL DEFAULT 0,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    updated_by varchar(50),
    updated_at timestamptz,
    confirmed_by varchar(50),
    confirmed_at timestamptz,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_sales_order_number UNIQUE (project_id, order_number),
    CONSTRAINT ck_sales_order_confirmed CHECK (status = 'quote' OR confirmed_at IS NOT NULL OR status = 'cancelled'),
    CONSTRAINT ck_sales_order_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_sales_order_project ON sales_order(project_id, status);
CREATE INDEX ix_sales_order_partner ON sales_order(project_id, partner_id);

CREATE TABLE sales_order_line (
    line_id varchar(50) PRIMARY KEY,
    sales_order_id varchar(50) NOT NULL REFERENCES sales_order(sales_order_id),
    line_no integer NOT NULL CHECK (line_no > 0),
    item_id varchar(50) NOT NULL,
    item_code varchar(50) NOT NULL,
    item_name varchar(100) NOT NULL,
    unit_code varchar(30),
    quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
    unit_price numeric(14,4) NOT NULL CHECK (unit_price >= 0),
    note varchar(500),
    CONSTRAINT uq_sales_order_line UNIQUE (sales_order_id, line_no)
);
