-- Who a payee name on a bank statement's withdrawals turned out to be, as a person chose it
-- (docs/architecture/adr/ADR-097-bank-payee-memory.md). Kept apart from bank_depositor_memory (V173): a partner can be a
-- customer and a supplier, and what a name means for money received says nothing about money paid. One row per name and
-- supplier. No foreign key into the partner module, as with the other billing tables.
CREATE TABLE bank_payee_memory (
    memory_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    payee_key varchar(200) NOT NULL,
    payee_name varchar(200) NOT NULL,
    partner_id varchar(50) NOT NULL,
    updated_by varchar(50) NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT uq_bank_payee_memory UNIQUE (project_id, payee_key, partner_id)
);
