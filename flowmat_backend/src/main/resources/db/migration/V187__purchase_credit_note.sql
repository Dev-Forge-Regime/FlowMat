-- V187: The purchase side's documents that take back (docs/architecture/adr/ADR-107-purchase-credit-notes.md): a supplier's credit
-- note, taken off one recorded purchase invoice, and money a supplier gave back out of one payment. New tables only. Amounts are
-- whole won and positive; both documents are recorded and cancelled, never changed.
CREATE TABLE purchase_credit_note (
    credit_note_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    invoice_id varchar(50) NOT NULL REFERENCES purchase_invoice(invoice_id),
    credit_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('recorded', 'cancelled')),
    issue_date date NOT NULL,
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    supplier_credit_number varchar(50),
    supply_amount numeric(18,0) NOT NULL CHECK (supply_amount > 0),
    tax_amount numeric(18,0) NOT NULL CHECK (tax_amount >= 0),
    total_amount numeric(18,0) NOT NULL CHECK (total_amount = supply_amount + tax_amount),
    reason varchar(500) NOT NULL,
    frees_receipts boolean NOT NULL,
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_purchase_credit_note_number UNIQUE (project_id, credit_number),
    CONSTRAINT uq_purchase_credit_note_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_purchase_credit_note_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_purchase_credit_note_invoice ON purchase_credit_note(invoice_id);
CREATE UNIQUE INDEX uq_purchase_credit_note_supplier_number ON purchase_credit_note(invoice_id, lower(supplier_credit_number))
    WHERE status = 'recorded' AND supplier_credit_number IS NOT NULL;

CREATE TABLE purchase_credit_note_line (
    line_id varchar(50) PRIMARY KEY,
    credit_note_id varchar(50) NOT NULL REFERENCES purchase_credit_note(credit_note_id),
    invoice_line_id varchar(50) NOT NULL REFERENCES purchase_invoice_line(line_id),
    line_no integer NOT NULL CHECK (line_no > 0),
    supply_amount numeric(18,0) NOT NULL CHECK (supply_amount > 0),
    CONSTRAINT uq_purchase_credit_note_line UNIQUE (credit_note_id, line_no)
);
CREATE INDEX ix_purchase_credit_note_line_invoice_line ON purchase_credit_note_line(invoice_line_id);

-- How much of a return credit (PO47) a credit note took up, so that an offset payment cannot take it again (ADR-068).
CREATE TABLE purchase_credit_note_credit (
    credit_note_id varchar(50) NOT NULL REFERENCES purchase_credit_note(credit_note_id),
    return_id varchar(50) NOT NULL,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    created_at timestamptz NOT NULL,
    released_at timestamptz,
    PRIMARY KEY (credit_note_id, return_id)
);
CREATE INDEX ix_purchase_credit_note_credit_return ON purchase_credit_note_credit(return_id) WHERE released_at IS NULL;

CREATE TABLE supplier_refund (
    refund_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    payment_id varchar(50) NOT NULL REFERENCES supplier_payment(payment_id),
    refund_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('recorded', 'cancelled')),
    refunded_on date NOT NULL,
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    method varchar(20) NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'other')),
    reason varchar(500) NOT NULL,
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_supplier_refund_number UNIQUE (project_id, refund_number),
    CONSTRAINT uq_supplier_refund_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_supplier_refund_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_supplier_refund_payment ON supplier_refund(payment_id);
