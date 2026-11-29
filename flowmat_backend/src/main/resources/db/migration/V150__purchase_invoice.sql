-- V150: Purchase invoices recorded from receipts and payments to suppliers (docs/architecture/adr/ADR-058-purchase-invoices.md).
-- The same rules as the sales side (V148, V149): whole won, the supplier's registered details kept as they were, recorded and
-- cancelled but never changed, a receipt on at most one recorded invoice, and allocations released, not removed, when their
-- payment is cancelled. Receipts and partners are kept by id with no foreign key (ADR-049 decision 1).
CREATE TABLE purchase_invoice (
    invoice_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    invoice_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('recorded', 'cancelled')),
    tax_type varchar(20) NOT NULL CHECK (tax_type IN ('taxable', 'zero_rated', 'exempt')),
    issue_date date NOT NULL,
    due_date date NOT NULL CHECK (due_date >= issue_date),
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    partner_business_number varchar(10),
    supplier_invoice_number varchar(50),
    supply_amount numeric(18,0) NOT NULL CHECK (supply_amount >= 0),
    tax_amount numeric(18,0) NOT NULL CHECK (tax_amount >= 0),
    total_amount numeric(18,0) NOT NULL CHECK (total_amount = supply_amount + tax_amount),
    note varchar(500),
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_purchase_invoice_number UNIQUE (project_id, invoice_number),
    CONSTRAINT uq_purchase_invoice_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_purchase_invoice_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
-- A supplier's own invoice number once among its recorded invoices.
CREATE UNIQUE INDEX uq_purchase_invoice_supplier_number ON purchase_invoice(project_id, partner_id, lower(supplier_invoice_number))
    WHERE status = 'recorded' AND supplier_invoice_number IS NOT NULL;
CREATE INDEX ix_purchase_invoice_partner ON purchase_invoice(project_id, partner_id, status);

CREATE TABLE purchase_invoice_line (
    line_id varchar(50) PRIMARY KEY,
    invoice_id varchar(50) NOT NULL REFERENCES purchase_invoice(invoice_id),
    line_no integer NOT NULL CHECK (line_no > 0),
    receipt_id varchar(50) NOT NULL,
    purchase_order_id varchar(50) NOT NULL,
    order_number varchar(30) NOT NULL,
    item_id varchar(50) NOT NULL,
    item_code varchar(50) NOT NULL,
    item_name varchar(100) NOT NULL,
    unit_code varchar(30),
    quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
    unit_price numeric(14,4) NOT NULL CHECK (unit_price >= 0),
    supply_amount numeric(18,0) NOT NULL CHECK (supply_amount >= 0),
    CONSTRAINT uq_purchase_invoice_line UNIQUE (invoice_id, line_no)
);

CREATE TABLE invoiced_receipt (
    receipt_id varchar(50) PRIMARY KEY,
    invoice_id varchar(50) NOT NULL REFERENCES purchase_invoice(invoice_id),
    project_id varchar(50) NOT NULL REFERENCES project(project_id)
);
CREATE INDEX ix_invoiced_receipt_invoice ON invoiced_receipt(invoice_id);

CREATE TABLE supplier_payment (
    payment_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    payment_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('recorded', 'cancelled')),
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    paid_on date NOT NULL,
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    method varchar(20) NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'card', 'bill', 'offset', 'other')),
    reference varchar(100),
    note varchar(500),
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_supplier_payment_number UNIQUE (project_id, payment_number),
    CONSTRAINT uq_supplier_payment_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_supplier_payment_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_supplier_payment_partner ON supplier_payment(project_id, partner_id, status);

CREATE TABLE supplier_payment_allocation (
    allocation_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    payment_id varchar(50) NOT NULL REFERENCES supplier_payment(payment_id),
    invoice_id varchar(50) NOT NULL REFERENCES purchase_invoice(invoice_id),
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    released_at timestamptz,
    CONSTRAINT uq_supplier_payment_allocation UNIQUE (payment_id, invoice_id, request_id)
);
CREATE INDEX ix_supplier_payment_allocation_invoice ON supplier_payment_allocation(invoice_id);
CREATE INDEX ix_supplier_payment_allocation_payment ON supplier_payment_allocation(payment_id);
CREATE INDEX ix_supplier_payment_allocation_project ON supplier_payment_allocation(project_id) WHERE released_at IS NULL;
