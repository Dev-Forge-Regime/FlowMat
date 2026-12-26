-- The drawing layer's wipeouts and underlays, document version 7 (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md).
ALTER TABLE workflow_editor_element DROP CONSTRAINT workflow_editor_element_element_type_check;
ALTER TABLE workflow_editor_element ADD CONSTRAINT workflow_editor_element_element_type_check CHECK (
    element_type IN ('rectangle', 'ellipse', 'polygon', 'line', 'freehand', 'text', 'group', 'dimension', 'polyline', 'insert',
        'leader', 'point', 'xline', 'ray', 'table', 'wipeout', 'image')
);
