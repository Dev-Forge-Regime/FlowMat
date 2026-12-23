-- Who a depositor name on a bank statement turned out to be, as a person chose it
-- (docs/architecture/adr/ADR-093-bank-depositor-memory.md). One row per name and customer: a name used for two customers
-- keeps both, and neither is then picked by itself. Partners are switched off, not deleted. As with the other billing tables,
-- there is no foreign key into the partner module; a row whose partner is gone is never picked or listed.
CREATE TABLE bank_depositor_memory (
    memory_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    depositor_key varchar(200) NOT NULL,
    depositor_name varchar(200) NOT NULL,
    partner_id varchar(50) NOT NULL,
    updated_by varchar(50) NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT uq_bank_depositor_memory UNIQUE (project_id, depositor_key, partner_id)
);
