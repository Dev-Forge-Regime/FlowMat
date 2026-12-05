-- V163: 고객 환불 (docs/architecture/adr/ADR-076-customer-refunds.md). 기록한 입금 가운데 어느 전표에도 없는 돈을 돌려준다. 원 단위 양수,
-- 그 입금에 남은 돈까지. 취소만 하고 고치지 않는다.
CREATE TABLE customer_refund (
    refund_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    payment_id varchar(50) NOT NULL REFERENCES customer_payment(payment_id),
    refund_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('issued', 'cancelled')),
    refunded_on date NOT NULL,
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    method varchar(20) NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'other')),
    reason varchar(500) NOT NULL,
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_customer_refund_number UNIQUE (project_id, refund_number),
    CONSTRAINT uq_customer_refund_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_customer_refund_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_customer_refund_payment ON customer_refund(payment_id);
