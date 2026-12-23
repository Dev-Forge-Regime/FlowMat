-- A credit note that reduces what was billed without anything coming back: a price reduction or an allowance on lines of one
-- issued invoice (docs/architecture/adr/ADR-094-sales-allowances.md). Its note is a sales_credit_note (V158); a note has either
-- return lines there or these. Only added, nothing changed.
CREATE TABLE sales_credit_note_allowance (
    line_id varchar(50) PRIMARY KEY,
    credit_note_id varchar(50) NOT NULL REFERENCES sales_credit_note(credit_note_id),
    line_no integer NOT NULL CHECK (line_no > 0),
    invoice_line_id varchar(50) NOT NULL REFERENCES sales_invoice_line(line_id),
    shipment_line_id varchar(50) NOT NULL,
    item_id varchar(50) NOT NULL,
    item_code varchar(50) NOT NULL,
    item_name varchar(100) NOT NULL,
    unit_code varchar(30),
    supply_amount numeric(18,0) NOT NULL CHECK (supply_amount > 0),
    CONSTRAINT uq_sales_credit_note_allowance UNIQUE (credit_note_id, line_no)
);
CREATE INDEX ix_sales_credit_note_allowance_invoice_line ON sales_credit_note_allowance(invoice_line_id);
CREATE INDEX ix_sales_credit_note_allowance_shipment_line ON sales_credit_note_allowance(shipment_line_id);
