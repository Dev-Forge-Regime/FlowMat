-- V196: Freight, duty and other costs of bought goods (docs/architecture/adr/ADR-117-purchase-extra-costs.md). Two new tables
-- only. A cost is split in whole won over receipts; it is never changed, only cancelled. It counts in the profit of sales orders
-- and in nothing else: no stock value, no ledger entry, no invoice.
CREATE TABLE purchase_cost (
    cost_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL,
    cost_number varchar(20) NOT NULL,
    request_id varchar(100) NOT NULL,
    kind varchar(20) NOT NULL CHECK (kind IN ('freight', 'duty', 'customs', 'insurance', 'other')),
    vendor_name varchar(100) NOT NULL,
    incurred_on date NOT NULL,
    amount numeric(15, 0) NOT NULL CHECK (amount > 0),
    basis varchar(20) NOT NULL CHECK (basis IN ('value', 'quantity')),
    note varchar(500),
    status varchar(20) NOT NULL CHECK (status IN ('recorded', 'cancelled')),
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_purchase_cost_number UNIQUE (project_id, cost_number),
    CONSTRAINT uq_purchase_cost_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_purchase_cost_cancelled CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);

CREATE TABLE purchase_cost_share (
    share_id varchar(50) PRIMARY KEY,
    cost_id varchar(50) NOT NULL REFERENCES purchase_cost(cost_id),
    receipt_id varchar(50) NOT NULL REFERENCES purchase_receipt(receipt_id),
    amount numeric(15, 0) NOT NULL CHECK (amount >= 0),
    CONSTRAINT uq_purchase_cost_share UNIQUE (cost_id, receipt_id)
);
CREATE INDEX ix_purchase_cost_share_receipt ON purchase_cost_share (receipt_id);
