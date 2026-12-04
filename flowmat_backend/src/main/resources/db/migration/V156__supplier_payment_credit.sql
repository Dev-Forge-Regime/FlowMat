-- V156: The return credits an offset payment uses (docs/architecture/adr/ADR-068-return-credit-offset.md). An offset settles a
-- supplier's invoices with what they credited for returns (PO47) instead of money; each row is how much of one credit one payment
-- used, in whole won. The credit is kept by its return id, with no foreign key into purchasing (ADR-049 decision 1). Released, not
-- removed, when the payment is cancelled.
CREATE TABLE supplier_payment_credit (
    payment_id varchar(50) NOT NULL REFERENCES supplier_payment(payment_id),
    return_id varchar(50) NOT NULL,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    created_at timestamptz NOT NULL,
    released_at timestamptz,
    PRIMARY KEY (payment_id, return_id)
);
CREATE INDEX ix_supplier_payment_credit_return ON supplier_payment_credit(return_id) WHERE released_at IS NULL;
