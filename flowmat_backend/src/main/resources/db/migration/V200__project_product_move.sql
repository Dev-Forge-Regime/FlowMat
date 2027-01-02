-- V200: The products a project has moved out of FlowMat to a service of their own (docs/architecture/adr/ADR-124-erp-moved-mark.md).
-- No row, or a row with returned_at, means the product is here. Only an operator writes this table, with scripts/product-move/;
-- FlowMat reads it. Whoever writes a row holds pg_advisory_xact_lock(hashtextextended('product-move|<product>|<project_id>', 0)).
CREATE TABLE project_product_move (
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    product varchar(10) NOT NULL CHECK (product IN ('erp', 'mes', 'crm')),
    moved_at timestamptz NOT NULL,
    moved_by varchar(100) NOT NULL CHECK (btrim(moved_by) <> ''),
    returned_at timestamptz,
    returned_by varchar(100),
    PRIMARY KEY (project_id, product),
    CONSTRAINT ck_project_product_move_returned CHECK ((returned_at IS NULL) = (returned_by IS NULL))
);
