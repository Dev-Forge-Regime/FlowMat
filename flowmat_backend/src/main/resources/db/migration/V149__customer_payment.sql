-- V149: Customer payments and their allocation to sales invoices (docs/architecture/adr/ADR-057-customer-payments.md).
-- Amounts are whole won. A payment is recorded and cancelled, never changed; cancelling it releases its allocations, whose rows
-- stay (released_at). An invoice's live allocations add up to at most its total, a payment's to at most its amount; the service
-- holds the project's billing lock while it checks both. Partners are kept by id with no foreign key (ADR-049 decision 1).
CREATE TABLE customer_payment (
    payment_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    payment_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('recorded', 'cancelled')),
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    received_on date NOT NULL,
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    method varchar(20) NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'card', 'bill', 'other')),
    reference varchar(100),
    note varchar(500),
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_customer_payment_number UNIQUE (project_id, payment_number),
    CONSTRAINT uq_customer_payment_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_customer_payment_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_customer_payment_partner ON customer_payment(project_id, partner_id, status);

CREATE TABLE payment_allocation (
    allocation_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    payment_id varchar(50) NOT NULL REFERENCES customer_payment(payment_id),
    invoice_id varchar(50) NOT NULL REFERENCES sales_invoice(invoice_id),
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    released_at timestamptz,
    CONSTRAINT uq_payment_allocation UNIQUE (payment_id, invoice_id, request_id)
);
CREATE INDEX ix_payment_allocation_invoice ON payment_allocation(invoice_id);
CREATE INDEX ix_payment_allocation_payment ON payment_allocation(payment_id);
CREATE INDEX ix_payment_allocation_project ON payment_allocation(project_id) WHERE released_at IS NULL;
