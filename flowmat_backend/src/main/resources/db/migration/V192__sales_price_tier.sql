-- V192: Customer prices that hold from a quantity and for a period (docs/architecture/adr/ADR-109-sales-price-tiers.md). A new
-- table only: sales_price (V160) stays as the customer's price with no quantity and no period, used when no row here applies.
-- The customer and the item are kept by id only (ADR-049 decision 1). Rows of one customer, item and minimum quantity do not
-- overlap in time; the server checks it under a lock.
CREATE TABLE sales_price_tier (
    tier_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    partner_id varchar(50) NOT NULL,
    item_id varchar(50) NOT NULL,
    min_quantity numeric(14, 4) NOT NULL CHECK (min_quantity >= 0),
    valid_from date NOT NULL,
    valid_to date,
    unit_price numeric(18, 4) NOT NULL CHECK (unit_price >= 0),
    note varchar(500),
    version bigint NOT NULL DEFAULT 0,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    updated_by varchar(50),
    updated_at timestamptz,
    CONSTRAINT ck_sales_price_tier_period CHECK (valid_to IS NULL OR valid_to >= valid_from),
    CONSTRAINT uq_sales_price_tier_start UNIQUE (project_id, partner_id, item_id, min_quantity, valid_from)
);
