-- Each time a customer was asked for money that is past due, and what they promised (docs/architecture/adr/ADR-113-overdue-follow-up.md).
-- A new table only. The customer is kept by id, with no foreign key into the partner module (ADR-049 decision 1). Rows are
-- cancelled, never changed or deleted. past_due_amount is what was past due when it was written down.
CREATE TABLE collection_contact (
    contact_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    partner_id varchar(50) NOT NULL,
    contacted_on date NOT NULL,
    method varchar(20) NOT NULL CHECK (method IN ('phone', 'visit', 'email', 'letter', 'other')),
    note varchar(500),
    past_due_amount numeric(18, 0) NOT NULL CHECK (past_due_amount >= 0),
    promised_on date,
    promised_amount numeric(18, 0),
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_collection_contact_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_collection_contact_promise CHECK (
        (promised_on IS NULL AND promised_amount IS NULL)
        OR (promised_on >= contacted_on AND promised_amount > 0 AND promised_amount <= past_due_amount)),
    CONSTRAINT ck_collection_contact_cancel CHECK ((cancelled_at IS NULL) = (cancelled_by IS NULL)
        AND (cancelled_at IS NULL) = (cancel_reason IS NULL))
);
CREATE INDEX idx_collection_contact_partner ON collection_contact (project_id, partner_id, contacted_on);
