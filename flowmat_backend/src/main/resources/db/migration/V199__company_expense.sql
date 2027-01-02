-- V199: Money the company spends without an invoice, and what it expects to spend every month
-- (docs/architecture/adr/ADR-122-company-expenses.md). Two new tables only. An expense is recorded and cancelled, never changed. A
-- month of a plan has at most one live expense, so the plan and the real one are never both counted.
CREATE TABLE expense_plan (
    expense_plan_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    plan_name varchar(100) NOT NULL,
    category varchar(20) NOT NULL CHECK (category IN ('payroll', 'insurance', 'rent', 'utilities', 'telecom', 'vehicle', 'supplies', 'meals', 'tax', 'fees', 'interest', 'other')),
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    day_of_month integer NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
    method varchar(20) NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'card', 'other')),
    payee varchar(100),
    first_month date NOT NULL CHECK (extract(day FROM first_month) = 1),
    last_month date CHECK (last_month IS NULL OR (extract(day FROM last_month) = 1 AND last_month >= first_month)),
    version bigint NOT NULL DEFAULT 0,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    updated_by varchar(50),
    updated_at timestamptz
);
CREATE INDEX ix_expense_plan_project ON expense_plan(project_id);

CREATE TABLE company_expense (
    expense_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    expense_number varchar(20) NOT NULL,
    request_id varchar(100) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('recorded', 'cancelled')),
    spent_on date NOT NULL,
    category varchar(20) NOT NULL CHECK (category IN ('payroll', 'insurance', 'rent', 'utilities', 'telecom', 'vehicle', 'supplies', 'meals', 'tax', 'fees', 'interest', 'other')),
    amount numeric(18,0) NOT NULL CHECK (amount > 0),
    method varchar(20) NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'card', 'other')),
    payee varchar(100),
    note varchar(500),
    expense_plan_id varchar(50) REFERENCES expense_plan(expense_plan_id),
    plan_month date,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL,
    cancelled_by varchar(50),
    cancelled_at timestamptz,
    cancel_reason varchar(500),
    CONSTRAINT uq_company_expense_number UNIQUE (project_id, expense_number),
    CONSTRAINT uq_company_expense_request UNIQUE (project_id, request_id),
    CONSTRAINT ck_company_expense_plan CHECK ((expense_plan_id IS NULL) = (plan_month IS NULL)),
    CONSTRAINT ck_company_expense_cancelled CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE INDEX ix_company_expense_spent_on ON company_expense(project_id, spent_on);
CREATE UNIQUE INDEX uq_company_expense_plan_month ON company_expense(expense_plan_id, plan_month) WHERE status = 'recorded';
