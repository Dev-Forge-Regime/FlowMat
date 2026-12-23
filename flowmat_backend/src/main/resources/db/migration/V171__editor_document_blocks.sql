-- Block definitions of a drawing: named groups of elements that 'insert' elements place
-- (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md, CAD content). A column is only added.
ALTER TABLE workflow_editor_document
    ADD COLUMN blocks_json jsonb;
