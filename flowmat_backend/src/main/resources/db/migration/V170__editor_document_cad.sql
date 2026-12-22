-- CAD content of the drawing layer (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md, CAD content).
-- Columns are only added; every existing row keeps its meaning with them empty.
ALTER TABLE workflow_editor_document
    ADD COLUMN units varchar(8),
    ADD COLUMN drawing_scale double precision,
    ADD COLUMN layers_json jsonb,
    ADD COLUMN extra_json jsonb;

ALTER TABLE workflow_editor_element
    ADD COLUMN layer_id text,
    ADD COLUMN by_layer_json jsonb,
    ADD COLUMN extra_json jsonb;

-- V12's type list, widened. 'insert' (block insertion, next to come) is allowed ahead of the server's own checks, which still
-- refuse it, so that adding it needs no further migration.
ALTER TABLE workflow_editor_element DROP CONSTRAINT workflow_editor_element_element_type_check;
ALTER TABLE workflow_editor_element ADD CONSTRAINT workflow_editor_element_element_type_check CHECK (
    element_type IN ('rectangle', 'ellipse', 'polygon', 'line', 'freehand', 'text', 'group', 'dimension', 'polyline', 'insert')
);
