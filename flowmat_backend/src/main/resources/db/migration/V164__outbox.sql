-- ADR-080: events written in the same transaction as the change they describe, and their delivery to each consumer.

CREATE TABLE outbox_event (
    event_id          uuid PRIMARY KEY,
    event_type        varchar(120) NOT NULL,
    schema_version    integer      NOT NULL CHECK (schema_version >= 1),
    source            varchar(60)  NOT NULL,
    organization_id   varchar(36),
    project_id        varchar(36),
    aggregate_id      varchar(64)  NOT NULL,
    aggregate_version bigint       NOT NULL,
    correlation_id    varchar(100) NOT NULL,
    causation_id      varchar(100),
    occurred_at       timestamptz  NOT NULL,
    payload           jsonb        NOT NULL,
    status            varchar(20)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed')),
    attempts          integer      NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at   timestamptz  NOT NULL,
    last_error        varchar(1000),
    delivered_at      timestamptz
);

CREATE INDEX idx_outbox_event_due ON outbox_event (next_attempt_at, occurred_at) WHERE status = 'pending';
CREATE INDEX idx_outbox_event_aggregate ON outbox_event (aggregate_id, aggregate_version);

CREATE TABLE outbox_delivery (
    event_id     uuid         NOT NULL REFERENCES outbox_event (event_id),
    consumer     varchar(100) NOT NULL,
    delivered_at timestamptz  NOT NULL,
    PRIMARY KEY (event_id, consumer)
);
