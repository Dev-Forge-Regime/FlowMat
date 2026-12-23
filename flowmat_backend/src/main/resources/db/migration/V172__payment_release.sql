-- Money taken back off an invoice and left on its payment (docs/architecture/adr/ADR-092-payment-release.md). One row per
-- command, payment and invoice: who, when and how much. The allocation rows themselves keep their released_at (V149).
CREATE TABLE payment_release (
    release_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    payment_id varchar(50) NOT NULL REFERENCES customer_payment(payment_id),
    invoice_id varchar(50) NOT NULL REFERENCES sales_invoice(invoice_id),
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    -- The release request, or the credit note that released it.
    request_id varchar(100) NOT NULL,
    credit_note_id varchar(50) REFERENCES sales_credit_note(credit_note_id),
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT uq_payment_release UNIQUE (project_id, request_id, payment_id, invoice_id)
);
CREATE INDEX ix_payment_release_payment ON payment_release(payment_id);
