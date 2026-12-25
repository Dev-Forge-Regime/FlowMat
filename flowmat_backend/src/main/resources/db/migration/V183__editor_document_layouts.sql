-- Layouts of a drawing: paper sheets with viewports onto the model and their own elements
-- (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md, layouts). A column is only added.
ALTER TABLE workflow_editor_document
    ADD COLUMN layouts_json jsonb;
