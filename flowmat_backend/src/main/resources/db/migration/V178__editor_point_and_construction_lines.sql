-- The drawing layer's point and construction lines (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md).
-- 'table' is allowed here ahead of the server's own checks, which still refuse it, so that widening this check (a lock and
-- a read of the whole table) happens once for both.
ALTER TABLE workflow_editor_element DROP CONSTRAINT workflow_editor_element_element_type_check;
ALTER TABLE workflow_editor_element ADD CONSTRAINT workflow_editor_element_element_type_check CHECK (
    element_type IN ('rectangle', 'ellipse', 'polygon', 'line', 'freehand', 'text', 'group', 'dimension', 'polyline', 'insert',
        'leader', 'point', 'xline', 'ray', 'table')
);
