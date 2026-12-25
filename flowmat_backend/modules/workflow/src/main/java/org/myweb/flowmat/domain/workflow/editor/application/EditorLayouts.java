package org.myweb.flowmat.domain.workflow.editor.application;

import static org.myweb.flowmat.domain.workflow.editor.application.EditorFields.bad;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashSet;
import java.util.Set;
import java.util.function.Consumer;

/**
 * A drawing's layouts: {@code {id, name, paper, landscape, viewports, elements}}, sheets of paper (in millimetres) with
 * windows onto the model and elements of their own (flowmat-editor {@code docs/cad-roadmap.md}). Like blocks, they are
 * stored as they were sent.
 */
final class EditorLayouts {

    /** Most the layouts of one drawing take. */
    static final int MAX_BYTES = EditorBlocks.MAX_BYTES;

    private EditorLayouts() {
    }

    /** {@code element} checks one element as the drawing's own are checked. */
    static void check(JsonNode layouts, Consumer<JsonNode> element) {
        if (!layouts.isArray()) {
            throw bad("layouts must be a list.");
        }
        Set<String> ids = new HashSet<>();
        Set<String> names = new HashSet<>();
        for (int index = 0; index < layouts.size(); index++) {
            String field = "layouts[" + index + "]";
            JsonNode layout = layouts.get(index);
            if (!layout.isObject()) {
                throw bad(field + " must be a JSON object.");
            }
            if (!ids.add(EditorFields.text(layout.get("id"), field + ".id"))) {
                throw bad(field + ".id is used by another layout.");
            }
            if (!names.add(EditorFields.text(layout.get("name"), field + ".name"))) {
                throw bad(field + ".name is used by another layout.");
            }
            paper(layout.get("paper"), field + ".paper");
            EditorFields.bool(layout.get("landscape"), field + ".landscape");
            viewports(layout.get("viewports"), field + ".viewports");
            EditorBlocks.elements(layout.get("elements"), field + ".elements", "layout", element, new HashSet<>());
        }
        EditorFields.storable(layouts, "layouts");
    }

    /** A named sheet, or its width and height. */
    private static void paper(JsonNode paper, String field) {
        if (paper != null && paper.isObject()) {
            positive(paper.get("width"), field + ".width");
            positive(paper.get("height"), field + ".height");
        } else {
            EditorFields.oneOf(paper, field, "A4", "A3", "A2", "A1", "A0");
        }
    }

    private static void viewports(JsonNode viewports, String list) {
        if (viewports == null || !viewports.isArray()) {
            throw bad(list + " must be a list.");
        }
        Set<String> ids = new HashSet<>();
        for (int index = 0; index < viewports.size(); index++) {
            String field = list + "[" + index + "]";
            JsonNode viewport = viewports.get(index);
            if (!viewport.isObject()) {
                throw bad(field + " must be a JSON object.");
            }
            if (!ids.add(EditorFields.text(viewport.get("id"), field + ".id"))) {
                throw bad(field + ".id is used by another viewport of the layout.");
            }
            EditorFields.number(viewport.get("x"), field + ".x");
            EditorFields.number(viewport.get("y"), field + ".y");
            positive(viewport.get("width"), field + ".width");
            positive(viewport.get("height"), field + ".height");
            EditorFields.point(viewport.get("center"), field + ".center");
            positive(viewport.get("scale"), field + ".scale");
            if (viewport.has("locked")) {
                EditorFields.bool(viewport.get("locked"), field + ".locked");
            }
            JsonNode hidden = viewport.get("hiddenLayerIds");
            if (hidden != null) {
                if (!hidden.isArray()) {
                    throw bad(field + ".hiddenLayerIds must be a list.");
                }
                // An id of no layer is ignored by the editor, so only its form is checked.
                hidden.forEach(id -> EditorFields.text(id, field + ".hiddenLayerIds"));
            }
        }
    }

    private static void positive(JsonNode value, String field) {
        if (EditorFields.number(value, field) <= 0) {
            throw bad(field + " must be greater than 0.");
        }
    }
}
