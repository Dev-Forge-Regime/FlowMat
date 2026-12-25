-- Receipts no supplier invoice is waited for, closed and reopened by a person with a reason
-- (docs/architecture/adr/ADR-106-unbilled-receipt-close.md). Added to only: the newest row (the highest seq) of a receipt says
-- whether it is closed. Written under the project's billing lock. No foreign key into the purchasing module, as with
-- invoiced_receipt; the ledger, receipts, stock and orders are not touched.
CREATE TABLE unbilled_receipt_close (
    close_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    receipt_id varchar(50) NOT NULL,
    seq integer NOT NULL,
    action varchar(10) NOT NULL CHECK (action IN ('close', 'reopen')),
    reason varchar(500),
    request_id varchar(100) NOT NULL,
    acted_by varchar(50) NOT NULL,
    acted_at timestamptz NOT NULL,
    CONSTRAINT uq_unbilled_receipt_close_seq UNIQUE (receipt_id, seq),
    CONSTRAINT uq_unbilled_receipt_close_request UNIQUE (project_id, request_id)
);
CREATE INDEX ix_unbilled_receipt_close_project ON unbilled_receipt_close(project_id, acted_at, close_id);
