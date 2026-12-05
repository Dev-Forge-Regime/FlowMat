-- V162: 대손 처리 (docs/architecture/adr/ADR-075-bad-debt.md). 받지 못할 돈을 발행한 매출 전표에서 떼어 낸다. 원 단위 양수이고 그 전표에
-- 남은 받을 돈까지다. 취소만 하고 고치지 않는다. 분개 내보내기는 대손상각비 계정을 쓰며, 있는 프로젝트는 835로 시작한다.
CREATE TABLE sales_write_off (
    write_off_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    invoice_id varchar(50) NOT NULL REFERENCES sales_invoice(invoice_id),
    write_off_number varchar(20) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('issued', 'cancelled')),
    written_off_on date NOT NULL,
    partner_id varchar(50) NOT NULL,
    partner_name varchar(100) NOT NULL,
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    reason varchar(500) NOT NULL,
    request_id varchar(100) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_sales_write_off_number UNIQUE (project_id, write_off_number),
    CONSTRAINT uq_sales_write_off_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_sales_write_off_cancelled CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_sales_write_off_invoice ON sales_write_off(invoice_id);

ALTER TABLE accounting_profile ADD COLUMN bad_debt_account varchar(20) NOT NULL DEFAULT '835';
