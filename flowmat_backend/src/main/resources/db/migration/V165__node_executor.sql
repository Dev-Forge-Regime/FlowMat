-- Built-in node executors (docs/architecture/adr/ADR-082-node-executor-spi.md).

-- A draft node's executor and its settings; publication pins the executor's version into the revision snapshot.
CREATE TABLE process_executor (
    process_id varchar(50) PRIMARY KEY REFERENCES process(process_id),
    executor_id varchar(100) NOT NULL,
    config_json jsonb NOT NULL CHECK (jsonb_typeof(config_json) = 'object'),
    version bigint NOT NULL CHECK (version >= 1),
    updated_by varchar(50) NOT NULL,
    updated_at timestamptz NOT NULL
);

-- One call of a node's executor for one attempt. requestId makes a resend return the recorded call instead of running
-- again; a call that is pending, accepted or of unknown outcome blocks another call for the same step.
CREATE TABLE flow_run_executor_call (
    call_id varchar(50) PRIMARY KEY,
    flow_run_id varchar(50) NOT NULL REFERENCES flow_run(flow_run_id),
    step_id varchar(50) NOT NULL REFERENCES flow_run_step(step_id),
    attempt_id varchar(50) NOT NULL UNIQUE REFERENCES flow_run_step_attempt(attempt_id),
    request_id varchar(36) NOT NULL,
    claim_token varchar(50) NOT NULL,
    executor_id varchar(100) NOT NULL,
    executor_version varchar(30) NOT NULL,
    status varchar(30) NOT NULL CHECK (status IN
        ('PENDING', 'SUCCEEDED', 'FAILED', 'ACCEPTED', 'OUTCOME_UNKNOWN', 'CANCELLED')),
    job_id varchar(100),
    error_code varchar(100),
    error_message varchar(4000),
    output_json jsonb,
    requested_by varchar(50) NOT NULL,
    started_at timestamptz NOT NULL,
    deadline_at timestamptz NOT NULL,
    ended_at timestamptz,
    UNIQUE (step_id, request_id),
    CONSTRAINT ck_flow_run_executor_call_job CHECK (status <> 'ACCEPTED' OR job_id IS NOT NULL),
    CONSTRAINT ck_flow_run_executor_call_failed CHECK (status <> 'FAILED' OR error_code IS NOT NULL)
);
CREATE INDEX idx_flow_run_executor_call_step ON flow_run_executor_call(step_id, started_at);
CREATE UNIQUE INDEX uq_flow_run_executor_call_open ON flow_run_executor_call(step_id)
    WHERE status IN ('PENDING', 'ACCEPTED', 'OUTCOME_UNKNOWN');
