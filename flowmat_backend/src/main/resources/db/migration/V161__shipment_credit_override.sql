-- V161: 여신 한도를 넘긴 고객에게 출하할 때 누가·언제·왜를 남긴다 (docs/architecture/adr/ADR-074-credit-on-shipment.md).
-- 있는 출하는 빈 칸이다.
ALTER TABLE sales_shipment ADD COLUMN credit_override_by varchar(50);
ALTER TABLE sales_shipment ADD COLUMN credit_override_at timestamptz;
ALTER TABLE sales_shipment ADD COLUMN credit_override_reason varchar(500);
ALTER TABLE sales_shipment ADD CONSTRAINT ck_sales_shipment_credit_override
    CHECK ((credit_override_at IS NULL) = (credit_override_reason IS NULL) AND (credit_override_at IS NULL) = (credit_override_by IS NULL));
