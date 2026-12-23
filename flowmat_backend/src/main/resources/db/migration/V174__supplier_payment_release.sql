-- Money paid to a supplier taken back off a purchase invoice and left on its payment
-- (docs/architecture/adr/ADR-092-payment-release.md), as V172 does for money received. One row per command: who, when and how
-- much. The allocation rows themselves keep their released_at (V150).
CREATE TABLE supplier_payment_release (
    release_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    payment_id varchar(50) NOT NULL REFERENCES supplier_payment(payment_id),
    invoice_id varchar(50) NOT NULL REFERENCES purchase_invoice(invoice_id),
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT uq_supplier_payment_release UNIQUE (project_id, request_id, payment_id, invoice_id)
);
CREATE INDEX ix_supplier_payment_release_payment ON supplier_payment_release(payment_id);
