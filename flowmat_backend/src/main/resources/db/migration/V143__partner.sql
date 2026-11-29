-- V143: Business partners (docs/architecture/adr/ADR-051-partner.md): one list of the customers and suppliers a project
-- deals with. A partner is a customer, a supplier or both. Other modules keep a partner's id with no foreign key
-- (ADR-049 decision 1), so this table points only at its project. Partners are switched off, never deleted.
CREATE TABLE partner (
    partner_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    partner_code varchar(30),
    partner_name varchar(100) NOT NULL,
    customer_yn char(1) NOT NULL DEFAULT 'N' CHECK (customer_yn IN ('Y', 'N')),
    supplier_yn char(1) NOT NULL DEFAULT 'N' CHECK (supplier_yn IN ('Y', 'N')),
    -- Ten digits that pass the check digit; shown as 123-45-67890.
    business_number varchar(10) CHECK (business_number IS NULL OR business_number ~ '^[0-9]{10}$'),
    representative varchar(50),
    contact_name varchar(50),
    phone varchar(30),
    email varchar(100),
    address varchar(200),
    -- Days from an invoice to its payment, for receivables and payables.
    payment_terms_days integer CHECK (payment_terms_days IS NULL OR payment_terms_days BETWEEN 0 AND 365),
    note varchar(500),
    active_yn char(1) NOT NULL DEFAULT 'Y' CHECK (active_yn IN ('Y', 'N')),
    version bigint NOT NULL DEFAULT 0,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    updated_by varchar(50),
    updated_at timestamptz,
    CONSTRAINT ck_partner_role CHECK (customer_yn = 'Y' OR supplier_yn = 'Y')
);
CREATE UNIQUE INDEX uq_partner_name ON partner(project_id, lower(partner_name));
CREATE UNIQUE INDEX uq_partner_code ON partner(project_id, lower(partner_code)) WHERE partner_code IS NOT NULL;
CREATE INDEX ix_partner_business_number ON partner(project_id, business_number) WHERE business_number IS NOT NULL;
