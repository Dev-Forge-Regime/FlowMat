-- V153: The account codes a project's journal export uses (docs/architecture/adr/ADR-061-accounting-export.md). One row per project;
-- a project with none exports with the default codes.
CREATE TABLE accounting_profile (
    project_id varchar(50) PRIMARY KEY REFERENCES project(project_id),
    receivable_account varchar(20) NOT NULL,
    revenue_account varchar(20) NOT NULL,
    output_vat_account varchar(20) NOT NULL,
    purchase_account varchar(20) NOT NULL,
    input_vat_account varchar(20) NOT NULL,
    payable_account varchar(20) NOT NULL,
    bank_account varchar(20) NOT NULL,
    cash_account varchar(20) NOT NULL,
    notes_receivable_account varchar(20) NOT NULL,
    notes_payable_account varchar(20) NOT NULL,
    version bigint NOT NULL,
    updated_by varchar(50) NOT NULL,
    updated_at timestamptz NOT NULL
);
