-- V160: Customer price lists (docs/architecture/adr/ADR-072-customer-prices.md). A customer may have its own unit price for an
-- item; a quote line for that customer and item starts from it. One price per customer and item in a project. The customer and
-- the item are kept by id only (no foreign key, ADR-049 decision 1); quotes keep their own prices, so a changed or removed price
-- does not touch them.
CREATE TABLE sales_price (
    price_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    partner_id varchar(50) NOT NULL,
    item_id varchar(50) NOT NULL,
    unit_price numeric(18, 4) NOT NULL CHECK (unit_price >= 0),
    note varchar(500),
    version bigint NOT NULL DEFAULT 0,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    updated_by varchar(50),
    updated_at timestamptz,
    CONSTRAINT uq_sales_price UNIQUE (project_id, partner_id, item_id)
);
