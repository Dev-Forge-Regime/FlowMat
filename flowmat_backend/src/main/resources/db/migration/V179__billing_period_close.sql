-- Which months of a project's money documents are closed (docs/architecture/adr/ADR-102-month-close.md). Added to only: each close
-- or reopening is one row, and the newest (the highest seq) says where the boundary is now. closed_through is the first day of
-- the last closed month, null when a reopening left no month closed. Written under the project's billing lock.
CREATE TABLE billing_period_close (
    close_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    seq integer NOT NULL,
    action varchar(10) NOT NULL CHECK (action IN ('close', 'reopen')),
    closed_through date,
    reason varchar(500),
    request_id varchar(100) NOT NULL,
    acted_by varchar(50) NOT NULL,
    acted_at timestamptz NOT NULL,
    CONSTRAINT uq_billing_period_close_seq UNIQUE (project_id, seq),
    CONSTRAINT uq_billing_period_close_request UNIQUE (project_id, request_id)
);
