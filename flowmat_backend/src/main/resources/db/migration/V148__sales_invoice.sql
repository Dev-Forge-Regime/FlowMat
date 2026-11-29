-- V148: The company's own business details and sales invoices made from shipments (docs/architecture/adr/ADR-056-sales-invoices.md).
-- Amounts are whole won. An invoice keeps both sides' registered details and its lines as they were when issued; it is cancelled,
-- never changed. A shipment is on at most one issued invoice (invoiced_shipment, emptied for an invoice when it is cancelled).
-- Shipments, partners and items are kept by id with no foreign key (ADR-049 decision 1).
CREATE TABLE billing_profile (
    project_id varchar(50) PRIMARY KEY REFERENCES project(project_id),
    company_name varchar(100) NOT NULL,
    business_number varchar(10) NOT NULL CHECK (business_number ~ '^[0-9]{10}$'),
    representative varchar(50),
    address varchar(200),
    business_type varchar(50),
    business_item varchar(50),
    email varchar(100),
    version bigint NOT NULL DEFAULT 0,
    updated_by varchar(50) NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE TABLE sales_invoice (
    invoice_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    invoice_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('issued', 'cancelled')),
    tax_type varchar(20) NOT NULL CHECK (tax_type IN ('taxable', 'zero_rated', 'exempt')),
    issue_date date NOT NULL,
    due_date date NOT NULL CHECK (due_date >= issue_date),
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    partner_business_number varchar(10),
    partner_representative varchar(50),
    partner_address varchar(200),
    company_name varchar(100) NOT NULL,
    company_business_number varchar(10) NOT NULL,
    company_representative varchar(50),
    company_address varchar(200),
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
    CONSTRAINT uq_sales_invoice_number UNIQUE (project_id, invoice_number),
    CONSTRAINT uq_sales_invoice_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_sales_invoice_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_sales_invoice_partner ON sales_invoice(project_id, partner_id, status);
CREATE INDEX ix_sales_invoice_issue_date ON sales_invoice(project_id, issue_date);

CREATE TABLE sales_invoice_line (
    line_id varchar(50) PRIMARY KEY,
    invoice_id varchar(50) NOT NULL REFERENCES sales_invoice(invoice_id),
    line_no integer NOT NULL CHECK (line_no > 0),
    shipment_id varchar(50) NOT NULL,
    shipment_number varchar(20) NOT NULL,
    shipment_line_id varchar(50) NOT NULL,
    item_id varchar(50) NOT NULL,
    item_code varchar(50) NOT NULL,
    item_name varchar(100) NOT NULL,
    unit_code varchar(30),
    quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
    unit_price numeric(14,4) NOT NULL CHECK (unit_price >= 0),
    supply_amount numeric(18,0) NOT NULL CHECK (supply_amount >= 0),
    CONSTRAINT uq_sales_invoice_line UNIQUE (invoice_id, line_no)
);

CREATE TABLE invoiced_shipment (
    shipment_id varchar(50) PRIMARY KEY,
    invoice_id varchar(50) NOT NULL REFERENCES sales_invoice(invoice_id),
    project_id varchar(50) NOT NULL REFERENCES project(project_id)
);
CREATE INDEX ix_invoiced_shipment_invoice ON invoiced_shipment(invoice_id);
