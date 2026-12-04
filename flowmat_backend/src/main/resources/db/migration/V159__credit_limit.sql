-- V159: Customer credit limits (docs/architecture/adr/ADR-071-credit-limit.md). A partner may have the most it may owe, in whole
-- won; empty is no limit. Confirming a quote that would take the customer over it is refused unless someone confirms it anyway
-- with a reason, which the order keeps. Existing partners have no limit and existing orders no override; nothing else changes.
ALTER TABLE partner ADD COLUMN credit_limit numeric(15, 0);
ALTER TABLE partner ADD CONSTRAINT ck_partner_credit_limit CHECK (credit_limit IS NULL OR credit_limit >= 0);
ALTER TABLE sales_order ADD COLUMN credit_override_by varchar(50);
ALTER TABLE sales_order ADD COLUMN credit_override_at timestamptz;
ALTER TABLE sales_order ADD COLUMN credit_override_reason varchar(500);
ALTER TABLE sales_order ADD CONSTRAINT ck_sales_order_credit_override
    CHECK ((credit_override_at IS NULL) = (credit_override_reason IS NULL) AND (credit_override_at IS NULL) = (credit_override_by IS NULL));
