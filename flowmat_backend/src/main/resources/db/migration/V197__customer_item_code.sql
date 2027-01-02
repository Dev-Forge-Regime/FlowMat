-- V197: What a customer calls our items (docs/architecture/adr/ADR-119-customer-item-codes.md). One new table, and empty columns on
-- the lines of sales orders, shipments and invoices, which keep the code as it was when the document was written. Rows there are
-- not touched: a document written before has no code and prints as it did.
CREATE TABLE customer_item_code (
    code_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    partner_id varchar(50) NOT NULL,
    item_id varchar(50) NOT NULL,
    customer_item_code varchar(50) NOT NULL CHECK (btrim(customer_item_code) <> ''),
    customer_item_name varchar(100),
    version bigint NOT NULL DEFAULT 0,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    updated_by varchar(50),
    updated_at timestamptz,
    CONSTRAINT uq_customer_item_code_item UNIQUE (project_id, partner_id, item_id)
);
-- A customer's code names one of our items, however its letters are typed.
CREATE UNIQUE INDEX uq_customer_item_code_code ON customer_item_code (project_id, partner_id, lower(customer_item_code));

ALTER TABLE sales_order_line ADD COLUMN customer_item_code varchar(50), ADD COLUMN customer_item_name varchar(100);
ALTER TABLE sales_shipment_line ADD COLUMN customer_item_code varchar(50), ADD COLUMN customer_item_name varchar(100);
ALTER TABLE sales_invoice_line ADD COLUMN customer_item_code varchar(50), ADD COLUMN customer_item_name varchar(100);
