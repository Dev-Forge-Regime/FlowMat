-- V158: Credit notes that take customer returns off an issued sales invoice (docs/architecture/adr/ADR-070-sales-credit-notes.md).
-- Amounts are whole won, positive, and taken off the invoice; the lines keep each return's item, quantity and the invoice's unit
-- price as they were. A credit note is cancelled, never changed. A return is on at most one issued credit note (credited_return,
-- emptied when the credit note is cancelled). Returns are kept by id with no foreign key (ADR-049 decision 1).
CREATE TABLE sales_credit_note (
    credit_note_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    invoice_id varchar(50) NOT NULL REFERENCES sales_invoice(invoice_id),
    credit_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('issued', 'cancelled')),
    issue_date date NOT NULL,
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    supply_amount numeric(18,0) NOT NULL CHECK (supply_amount >= 0),
    tax_amount numeric(18,0) NOT NULL CHECK (tax_amount >= 0),
    total_amount numeric(18,0) NOT NULL CHECK (total_amount > 0 AND total_amount = supply_amount + tax_amount),
    reason varchar(500) NOT NULL,
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_sales_credit_note_number UNIQUE (project_id, credit_number),
    CONSTRAINT uq_sales_credit_note_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_sales_credit_note_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_sales_credit_note_invoice ON sales_credit_note(invoice_id);

CREATE TABLE sales_credit_note_line (
    line_id varchar(50) PRIMARY KEY,
    credit_note_id varchar(50) NOT NULL REFERENCES sales_credit_note(credit_note_id),
    line_no integer NOT NULL CHECK (line_no > 0),
    return_id varchar(50) NOT NULL,
    return_number varchar(20) NOT NULL,
    shipment_line_id varchar(50) NOT NULL,
    item_id varchar(50) NOT NULL,
    item_code varchar(50) NOT NULL,
    item_name varchar(100) NOT NULL,
    unit_code varchar(30),
    quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
    unit_price numeric(14,4) NOT NULL CHECK (unit_price >= 0),
    supply_amount numeric(18,0) NOT NULL CHECK (supply_amount >= 0),
    CONSTRAINT uq_sales_credit_note_line UNIQUE (credit_note_id, line_no)
);

CREATE TABLE credited_return (
    return_id varchar(50) PRIMARY KEY,
    credit_note_id varchar(50) NOT NULL REFERENCES sales_credit_note(credit_note_id),
    project_id varchar(50) NOT NULL REFERENCES project(project_id)
);
CREATE INDEX ix_credited_return_credit_note ON credited_return(credit_note_id);
