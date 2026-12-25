package org.myweb.flowmat.domain.workflow.editor.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.IntegrationTestSupport;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * CAD content of the drawing layer (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md, CAD content): units, scale,
 * layers, dimensions and polylines are stored and read back, the document's version follows its content, fields this server does
 * not know are kept, and a document without any of it reads as before.
 */
@AutoConfigureMockMvc
class EditorCadContentIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mockMvc;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private ObjectMapper mapper;
    @Autowired private JdbcTemplate jdbc;

    private String workflowId;

    @BeforeEach
    void workflow() throws Exception {
        workflowId = data(DEMO_OWNER, post("/workflows"), Map.of("projectId", DEMO_PROJECT,
            "workflowName", "CAD " + UUID.randomUUID())).path("workflowId").asText();
    }

    @Test
    void aDocumentWithoutCadContentReadsAsBefore() throws Exception {
        JsonNode saved = save(0, Map.of("schemaVersion", 1), rectangle("shape-1"));
        assertThat(names(saved)).containsExactly("schemaVersion", "camera", "nextElementSeq", "version", "versionNonce", "elements");
        assertThat(names(saved.path("elements").get(0))).containsExactly("id", "type", "x", "y", "width", "height", "rotation",
            "opacity", "parentId", "locked", "hidden", "order", "geometry", "style", "version", "versionNonce");
        assertThat(saved.path("schemaVersion").asInt()).isEqualTo(1);
        assertThat(document()).isEqualTo(saved);
    }

    @Test
    void cadContentIsStoredAndReadBack() throws Exception {
        Map<String, Object> layer = Map.of("id", "walls", "name", "Walls", "visible", true, "locked", true, "color", "#ff0000",
            "lineType", "dashdot", "lineWeight", 0.35);
        Map<String, Object> onLayer = with(rectangle("shape-1"), "layerId", "walls",
            "byLayer", Map.of("color", true, "lineType", false));
        // A locked layer is drawing information, not a permission: the element on it is still saved.
        JsonNode saved = save(0, Map.of("schemaVersion", 2, "units", "mm", "drawingScale", 50, "layers", List.of(layer)),
            onLayer, dimension("dim-1"), polyline("poly-1"), radius("dim-2"), angular("dim-3"), hatched("shape-2"),
            inside(inside(polyline("poly-2"), "style", "strokeStyle", "dashdot"), "style", "lineWeight", 0.5));

        assertThat(saved.path("schemaVersion").asInt()).isEqualTo(2);
        assertThat(saved.path("units").asText()).isEqualTo("mm");
        assertThat(saved.path("drawingScale").asDouble()).isEqualTo(50);
        assertThat(saved.path("layers")).isEqualTo(json(List.of(layer)));
        JsonNode first = saved.path("elements").get(0);
        assertThat(first.path("layerId").asText()).isEqualTo("walls");
        assertThat(first.path("byLayer")).isEqualTo(json(Map.of("color", true, "lineType", false)));
        List<Map<String, Object>> drafting = List.of(dimension("dim-1"), polyline("poly-1"), radius("dim-2"), angular("dim-3"));
        for (int index = 1; index <= drafting.size(); index++) {
            Map<String, Object> sent = drafting.get(index - 1);
            JsonNode read = saved.path("elements").get(index);
            assertThat(read.path("type").asText()).isEqualTo(sent.get("type"));
            assertThat(read.path("geometry")).isEqualTo(json(sent.get("geometry")));
            assertThat(read.path("style")).isEqualTo(json(sent.get("style")));
        }
        assertThat(saved.path("elements").get(5).path("style")).isEqualTo(json(hatched("shape-2").get("style")));
        assertThat(saved.path("elements").get(6).path("style").path("strokeStyle").asText()).isEqualTo("dashdot");
        assertThat(saved.path("elements").get(6).path("style").path("lineWeight").asDouble()).isEqualTo(0.5);
        assertThat(document()).isEqualTo(saved);
    }

    @Test
    void elementChangesMoveTheDocumentBetweenVersions() throws Exception {
        assertThat(save(0, Map.of(), rectangle("shape-1")).path("schemaVersion").asInt()).isEqualTo(1);
        List<Map<String, Object>> drafting = List.of(dimension("new"), polyline("new"),
            with(rectangle("new"), "layerId", "walls"), with(rectangle("new"), "byLayer", Map.of()), hatched("new"),
            inside(rectangle("new"), "style", "lineWeight", 0.35), inside(rectangle("new"), "style", "strokeStyle", "dashdot"));
        for (int index = 0; index < drafting.size(); index++) {
            Map<String, Object> element = with(drafting.get(index), "id", "new-" + index);
            JsonNode added = data(DEMO_OWNER, patch(path() + "/elements"), Map.of("changes", List.of(Map.of("element", element))));
            assertThat(added.path("schemaVersion").asInt()).isEqualTo(2);
            JsonNode removed = data(DEMO_OWNER, patch(path() + "/elements"),
                Map.of("changes", List.of(Map.of("deleteId", "new-" + index, "baseVersion", 1))));
            assertThat(removed.path("schemaVersion").asInt()).isEqualTo(1);
            assertThat(document()).isEqualTo(removed);
        }
        // Document content keeps version 2 whatever happens to the elements, until a whole save drops it.
        JsonNode withUnits = save(document().path("version").asInt(), Map.of("units", "m"), rectangle("shape-1"));
        assertThat(withUnits.path("schemaVersion").asInt()).isEqualTo(2);
        JsonNode changed = data(DEMO_OWNER, patch(path() + "/elements"), Map.of("changes", List.of(
            Map.of("element", rectangle("shape-2")))));
        assertThat(changed.path("schemaVersion").asInt()).isEqualTo(2);
        assertThat(changed.path("units").asText()).isEqualTo("m");
        JsonNode plain = save(changed.path("version").asInt(), Map.of("schemaVersion", 2, "layers", List.of()), rectangle("shape-1"));
        assertThat(plain.path("schemaVersion").asInt()).isEqualTo(1);
    }

    @Test
    void fieldsThisServerDoesNotKnowAreKept() throws Exception {
        Map<String, Object> element = with(rectangle("shape-1"), "hatch", Map.of("pattern", "ansi31"), "note", "keep me");
        JsonNode saved = save(0, Map.of("plots", List.of(Map.of("id", "a3")), "selectedIds", List.of("shape-1")), element);
        assertThat(saved.path("plots")).isEqualTo(json(List.of(Map.of("id", "a3"))));
        assertThat(saved.has("selectedIds")).isFalse();
        assertThat(saved.path("elements").get(0).path("hatch")).isEqualTo(json(Map.of("pattern", "ansi31")));
        assertThat(saved.path("elements").get(0).path("note").asText()).isEqualTo("keep me");
        assertThat(document()).isEqualTo(saved);

        // Another element's change leaves them; sending back what was read keeps them and nothing the response added.
        JsonNode patched = data(DEMO_OWNER, patch(path() + "/elements"), Map.of("changes", List.of(
            Map.of("element", rectangle("shape-2")))));
        assertThat(patched.path("plots")).isEqualTo(saved.path("plots"));
        assertThat(patched.path("elements").get(0).path("note").asText()).isEqualTo("keep me");
        JsonNode again = putBack(patched, patched.path("version").asInt());
        assertThat(content(again)).isEqualTo(content(patched));
        assertThat(jdbc.queryForObject("select extra_json::text from workflow_editor_document where workflow_id = ?", String.class,
            workflowId)).doesNotContain("versionNonce", "selectedIds");

        String big = "x".repeat(WorkflowEditorDocumentService.MAX_CARRIED_BYTES);
        refused(Map.of("changes", List.of(Map.of("element", with(rectangle("shape-3"), "note", big)))), "the limit is");
        assertThat(document()).isEqualTo(again);
    }

    @Test
    void aLeaderMakesTheDocumentVersion3() throws Exception {
        JsonNode saved = save(0, Map.of("schemaVersion", 3), leader("note-1"));
        assertThat(saved.path("schemaVersion").asInt()).isEqualTo(3);
        assertThat(saved.path("elements").get(0).path("geometry")).isEqualTo(json(leader("note-1").get("geometry")));
        assertThat(document()).isEqualTo(saved);
        JsonNode removed = data(DEMO_OWNER, patch(path() + "/elements"),
            Map.of("changes", List.of(Map.of("deleteId", "note-1", "baseVersion", 1))));
        assertThat(removed.path("schemaVersion").asInt()).isEqualTo(1);

        JsonNode held = save(removed.path("version").asInt(), Map.of("blocks", List.of(block("note", part(leader("tip"))))));
        assertThat(held.path("schemaVersion").asInt()).isEqualTo(3);

        refusedElement(inside(leader("e"), "geometry", "points", List.of(Map.of("x", 0, "y", 0))), "geometry.points");
        refusedElement(inside(leader("e"), "geometry", "text", 1), "geometry.text");
        refusedElement(inside(leader("e"), "geometry", "arrow", "dot"), "geometry.arrow");
        for (String field : List.of("stroke", "color", "fontFamily", "strokeWidth", "fontSize", "strokeStyle", "opacity")) {
            refusedElement(inside(leader("e"), "style", field, -2), "style." + field);
        }
    }

    @Test
    void pointsAndConstructionLinesMakeTheDocumentVersion4() throws Exception {
        int version = 0;
        for (Map<String, Object> element : List.of(point("p-1"), construction("x-1", "xline"), construction("r-1", "ray"))) {
            // Sent as an older version, the content still says what it is.
            JsonNode saved = save(version, Map.of("schemaVersion", 1), element, leader("note-1"));
            assertThat(saved.path("schemaVersion").asInt()).isEqualTo(4);
            assertThat(saved.path("elements").get(0).path("type").asText()).isEqualTo(element.get("type"));
            assertThat(saved.path("elements").get(0).path("geometry")).isEqualTo(json(element.get("geometry")));
            assertThat(document()).isEqualTo(saved);
            JsonNode removed = data(DEMO_OWNER, patch(path() + "/elements"), Map.of("changes", List.of(
                Map.of("deleteId", element.get("id"), "baseVersion", saved.path("elements").get(0).path("version").asInt()))));
            assertThat(removed.path("schemaVersion").asInt()).isEqualTo(3);
            version = removed.path("version").asInt();
        }
        JsonNode held = save(version, Map.of("blocks", List.of(block("mark", part(point("at"))))));
        assertThat(held.path("schemaVersion").asInt()).isEqualTo(4);

        for (String type : List.of("xline", "ray")) {
            refusedElement(inside(construction("e", type), "geometry", "points", List.of(Map.of("x", 0, "y", 0))),
                "geometry.points");
            refusedElement(inside(construction("e", type), "geometry", "points",
                List.of(Map.of("x", 0, "y", 0), Map.of("x", 1, "y", 0), Map.of("x", 2, "y", 0))), "geometry.points");
            refusedElement(inside(construction("e", type), "geometry", "points",
                List.of(Map.of("x", 3, "y", 4), Map.of("x", 3.0, "y", 4))), "two different points");
            refusedElement(inside(construction("e", type), "geometry", "points",
                List.of(Map.of("x", 0, "y", 0), Map.of("x", 1))), "geometry.points[1].y");
        }
        refusedElement(with(construction("e", "xline"), "geometry", Map.of()), "geometry.points");
        refusedElement(inside(construction("e", "xline"), "geometry", "points",
            List.of(Map.of("x", "0", "y", 0), Map.of("x", 1, "y", 0))), "geometry.points[0].x");
        for (String field : List.of("stroke", "strokeWidth", "strokeStyle", "opacity", "startArrow")) {
            refusedElement(inside(point("e"), "style", field, -2), "style." + field);
            refusedElement(inside(construction("e", "ray"), "style", field, -2), "style." + field);
        }
    }

    @Test
    void aTableMakesTheDocumentVersion5() throws Exception {
        JsonNode saved = save(0, Map.of("schemaVersion", 1), table("t-1"), point("p-1"));
        assertThat(saved.path("schemaVersion").asInt()).isEqualTo(5);
        assertThat(saved.path("elements").get(0).path("geometry")).isEqualTo(json(table("t-1").get("geometry")));
        assertThat(saved.path("elements").get(0).path("style")).isEqualTo(json(table("t-1").get("style")));
        assertThat(document()).isEqualTo(saved);
        JsonNode removed = data(DEMO_OWNER, patch(path() + "/elements"),
            Map.of("changes", List.of(Map.of("deleteId", "t-1", "baseVersion", 1))));
        assertThat(removed.path("schemaVersion").asInt()).isEqualTo(4);

        JsonNode held = save(removed.path("version").asInt(), Map.of("blocks", List.of(block("title", part(table("in"))))));
        assertThat(held.path("schemaVersion").asInt()).isEqualTo(5);
        refusedSave(Map.of("blocks", List.of(block("a", part(inside(table("e"), "geometry", "columns", List.of()))))),
            "geometry.columns");
        refusedSave(Map.of("schemaVersion", 7), "Unsupported editor document schemaVersion.");
    }

    @Test
    void aTableOutsideTheEditorsLimitsIsRefused() throws Exception {
        // At the limits it is taken: 100 by 50 is 5000 cells, a 2000-character text, a merge to the last corner.
        Map<String, Object> full = grid("full", Collections.nCopies(100, 1), Collections.nCopies(50, 1), List.of(
            Map.of("row", 0, "col", 0, "text", "x".repeat(2000)),
            Map.of("row", 48, "col", 98, "rowSpan", 2, "colSpan", 2, "text", "")));
        data(DEMO_OWNER, patch(path() + "/elements"), Map.of("changes", List.of(Map.of("element", full))));
        data(DEMO_OWNER, patch(path() + "/elements"), Map.of("changes", List.of(Map.of("element",
            grid("tall", List.of(1), Collections.nCopies(500, 1), List.of())))));

        List<Object> one = List.of(1);
        refusedElement(grid("e", List.of(), one, List.of()), "geometry.columns");
        refusedElement(grid("e", one, List.of(), List.of()), "geometry.rows");
        refusedElement(grid("e", List.of(0), one, List.of()), "geometry.columns[0]");
        refusedElement(grid("e", one, List.of(-1), List.of()), "geometry.rows[0]");
        refusedElement(grid("e", List.of("1"), one, List.of()), "geometry.columns[0]");
        refusedElement(grid("e", Collections.nCopies(101, 1), one, List.of()), "1 to 100");
        refusedElement(grid("e", one, Collections.nCopies(501, 1), List.of()), "1 to 500");
        refusedElement(grid("e", Collections.nCopies(100, 1), Collections.nCopies(51, 1), List.of()), "at most 5000 cells");
        refusedElement(with(table("e"), "geometry", Map.of("columns", one, "rows", one)), "geometry.cells");

        Map<String, Object> cell = Map.of("row", 0, "col", 0, "text", "a");
        for (Map.Entry<String, Object> wrong : Map.<String, Object>of("row", -1, "col", 2, "rowSpan", 0, "colSpan", 3,
            "text", 1, "align", "top").entrySet()) {
            refusedElement(grid("e", List.of(1, 1), List.of(1, 1), List.of(with(cell, wrong.getKey(), wrong.getValue()))),
                "geometry.cells[0]." + wrong.getKey());
        }
        refusedElement(grid("e", one, one, List.of(with(cell, "row", 0.5))), "geometry.cells[0].row");
        refusedElement(grid("e", one, one, List.of(with(cell, "text", "x".repeat(2001)))), "geometry.cells[0].text");
        refusedElement(grid("e", one, one, List.of(with(cell, "text", "a\u0000b"))), "cannot store");
        refusedElement(grid("e", List.of(1, 1), List.of(1), List.of(with(cell, "colSpan", 2), with(cell, "col", 1))),
            "overlaps another cell");
        for (String field : List.of("stroke", "color", "fontFamily", "strokeWidth", "fontSize", "strokeStyle", "opacity", "fill")) {
            refusedElement(inside(table("e"), "style", field, -2), "style." + field);
        }
        assertThat(document().path("elements")).hasSize(2);
    }

    /** A row of a type the database takes and this server does not: it reads it, and says why it will not change the rest. */
    @Test
    void anElementOfAnUnknownTypeIsReadAndCanBeDeletedButNothingElseChanges() throws Exception {
        save(0, Map.of(), rectangle("shape-1"), rectangle("shape-2"));
        // Every type the database takes is now known here, so its check is set aside for a type of a later version.
        String check = "workflow_editor_element_element_type_check";
        String definition = jdbc.queryForObject("select pg_get_constraintdef(oid) from pg_constraint where conname = ?",
            String.class, check);
        jdbc.execute("alter table workflow_editor_element drop constraint " + check);
        try {
            jdbc.update("update workflow_editor_element set element_type = 'hologram' where workflow_id = ? and element_id = ?",
                workflowId, "shape-2");
            JsonNode read = document();
            assertThat(read.path("elements").get(1).path("type").asText()).isEqualTo("hologram");

            refused(Map.of("changes", List.of(Map.of("element", rectangle("shape-3")))), "does not know: hologram.");
            assertThat(document()).isEqualTo(read);
            JsonNode removed = data(DEMO_OWNER, patch(path() + "/elements"), Map.of("changes", List.of(
                Map.of("deleteId", "shape-2", "baseVersion", read.path("elements").get(1).path("version").asInt()))));
            assertThat(removed.path("elements")).hasSize(1);
        } finally {
            jdbc.update("delete from workflow_editor_element where element_type = 'hologram'");
            jdbc.execute("alter table workflow_editor_element add constraint " + check + " " + definition);
        }
    }

    @Test
    void layerIdsAndByLayerMarksDoNotCountAsUnknownFields() throws Exception {
        String layerId = "l".repeat(WorkflowEditorDocumentService.MAX_CARRIED_BYTES / 2);
        Map<String, Object> first = with(rectangle("shape-1"), "layerId", layerId, "byLayer", Map.of("color", true));
        Map<String, Object> second = with(rectangle("shape-2"), "layerId", layerId + "l");
        assertThat(save(0, Map.of(), first, second).path("elements")).hasSize(2);
    }

    @Test
    void aDrawingOverTheSizeLimitTakesNoMoreButCanLoseElements() throws Exception {
        String big = "x".repeat(WorkflowEditorDocumentService.MAX_DRAWING_BYTES);
        refused(Map.of("changes", List.of(Map.of("element", inside(rectangle("big"), "geometry", "note", big)))),
            "The drawing takes");
        assertThat(document().path("elements")).isEmpty();

        save(0, Map.of(), rectangle("shape-1"), rectangle("shape-2"));
        // A drawing stored over the limit, as one could be after the limit is lowered.
        jdbc.update("update workflow_editor_element set geometry_json = ?::jsonb where workflow_id = ? and element_id = ?",
            "{\"note\":\"" + big + "\"}", workflowId, "shape-1");
        refused(Map.of("changes", List.of(Map.of("element", rectangle("shape-3")))), "The drawing takes");
        JsonNode removed = data(DEMO_OWNER, patch(path() + "/elements"),
            Map.of("changes", List.of(Map.of("deleteId", "shape-2", "baseVersion", 1))));
        assertThat(removed.path("elements")).hasSize(1);
    }

    @Test
    void wrongValuesAreRefusedByName() throws Exception {
        refusedSave(Map.of("schemaVersion", 7), "Unsupported editor document schemaVersion.");
        refusedSave(Map.of("units", "km"), "units must be one of");
        refusedSave(Map.of("units", 1), "units must be one of");
        refusedSave(Map.of("drawingScale", 0), "drawingScale must be greater than 0.");
        refusedSave(Map.of("drawingScale", "50"), "drawingScale must be a finite number.");
        refusedSave(Map.of("layers", "walls"), "layers must be a list.");
        Map<String, Object> layer = Map.of("id", "a", "name", "A", "visible", true, "locked", false);
        refusedSave(Map.of("layers", List.of(layer, layer)), "layers[1].id is used by another layer.");
        for (Map.Entry<String, Object> wrong : Map.<String, Object>of("id", " ", "name", "", "visible", "yes", "locked", 0,
            "color", 5, "lineType", "wavy", "lineWeight", -1).entrySet()) {
            refusedSave(Map.of("layers", List.of(with(layer, wrong.getKey(), wrong.getValue()))), "layers[0]." + wrong.getKey());
        }
        refusedSave(Map.of("note", "a\u0000b"), "cannot store");

        refusedElement(with(rectangle("e"), "layerId", 3), "layerId must be a non-empty string.");
        refusedElement(with(rectangle("e"), "byLayer", true), "byLayer must be a JSON object.");
        refusedElement(with(rectangle("e"), "byLayer", Map.of("color", "yes")), "byLayer.color must be true or false.");
        refusedElement(inside(dimension("e"), "geometry", "kind", "radial"), "geometry.kind");
        refusedElement(inside(dimension("e"), "geometry", "kind", "angular"), "geometry.vertex");
        refusedElement(inside(angular("e"), "geometry", "vertex", Map.of("y", 0)), "geometry.vertex.x");
        refusedElement(inside(dimension("e"), "geometry", "axis", "diagonal"), "geometry.axis");
        refusedElement(inside(dimension("e"), "geometry", "from", Map.of("x", 1)), "geometry.from.y");
        refusedElement(inside(dimension("e"), "geometry", "to", 4), "geometry.to");
        refusedElement(inside(dimension("e"), "geometry", "offset", "1"), "geometry.offset");
        refusedElement(inside(dimension("e"), "geometry", "text", ""), "geometry.text");
        refusedElement(inside(dimension("e"), "geometry", "precision", -1), "geometry.precision");
        for (String field : List.of("stroke", "color", "fontFamily", "strokeWidth", "fontSize", "strokeStyle", "opacity")) {
            refusedElement(inside(dimension("e"), "style", field, -2), "style." + field);
        }
        refusedElement(inside(polyline("e"), "geometry", "points", List.of(Map.of("x", 0, "y", 0))), "geometry.points");
        refusedElement(inside(polyline("e"), "geometry", "points",
            List.of(Map.of("x", 0, "y", 0, "bulge", "1"), Map.of("x", 1, "y", 0))), "geometry.points[0].bulge");
        refusedElement(inside(polyline("e"), "geometry", "closed", "no"), "geometry.closed");
        for (String field : List.of("fill", "stroke", "strokeWidth", "strokeStyle", "opacity")) {
            refusedElement(inside(polyline("e"), "style", field, -2), "style." + field);
        }
        refusedElement(inside(rectangle("e"), "style", "lineWeight", -0.1), "style.lineWeight must be 0 or more.");
        refusedElement(inside(rectangle("e"), "style", "hatch", "lines"), "style.hatch must be a JSON object.");
        Map<String, Object> hatch = Map.of("pattern", "lines", "angle", 45, "spacing", 8);
        for (Map.Entry<String, Object> wrong : Map.<String, Object>of("pattern", "dots", "angle", "45", "spacing", 0,
            "color", "").entrySet()) {
            refusedElement(inside(rectangle("e"), "style", "hatch", with(hatch, wrong.getKey(), wrong.getValue())),
                "style.hatch." + wrong.getKey());
        }
        refusedElement(with(rectangle("e"), "type", "wall"), "Unsupported editor element type.");
        assertThat(document().path("elements")).isEmpty();
    }

    @Test
    void blocksAndInsertsAreStoredAndReadBack() throws Exception {
        List<Object> blocks = List.of(
            block("pump", part(rectangle("body")), part(with(polyline("pipe"), "layerId", "walls", "note", "keep me"))),
            block("station", part(insert("left", "pump")), part(insert("right", "pump"))));
        Map<String, Object> placed = inside(inside(insert("pump-1", "station"), "geometry", "mirrored", true),
            "geometry", "attributes", Map.of("tag", "P-101", "maker", ""));
        JsonNode saved = save(0, Map.of("blocks", blocks), placed);
        assertThat(saved.path("schemaVersion").asInt()).isEqualTo(2);
        assertThat(saved.path("blocks")).isEqualTo(json(blocks));
        assertThat(saved.path("elements").get(0).path("geometry")).isEqualTo(json(placed.get("geometry")));
        assertThat(document()).isEqualTo(saved);

        // An element's change leaves the definitions, and an insert may name a block that is not there.
        JsonNode changed = data(DEMO_OWNER, patch(path() + "/elements"), Map.of("changes", List.of(
            Map.of("element", insert("lost", "gone")))));
        assertThat(changed.path("blocks")).isEqualTo(saved.path("blocks"));

        // Definitions alone, and an insert alone, each make the document version 2; an empty list does not.
        JsonNode only = save(changed.path("version").asInt(), Map.of("blocks", blocks), rectangle("shape-1"));
        assertThat(only.path("schemaVersion").asInt()).isEqualTo(2);
        JsonNode insertOnly = save(only.path("version").asInt(), Map.of(), insert("lost", "gone"));
        assertThat(insertOnly.path("schemaVersion").asInt()).isEqualTo(2);
        assertThat(insertOnly.has("blocks")).isFalse();
        JsonNode plain = save(insertOnly.path("version").asInt(), Map.of("blocks", List.of()), rectangle("shape-1"));
        assertThat(plain.path("schemaVersion").asInt()).isEqualTo(1);
    }

    @Test
    void wrongBlocksAreRefusedByName() throws Exception {
        refusedSave(Map.of("blocks", "pump"), "blocks must be a list.");
        refusedSave(Map.of("blocks", List.of("pump")), "blocks[0] must be a JSON object.");
        refusedSave(Map.of("blocks", List.of(block("a"), block("a"))), "blocks[1].id is used by another block.");
        refusedSave(Map.of("blocks", List.of(with(block("a"), "name", ""))), "blocks[0].name");
        refusedSave(Map.of("blocks", List.of(with(block("a"), "base", Map.of("x", 0)))), "blocks[0].base.y");
        refusedSave(Map.of("blocks", List.of(with(block("a"), "elements", Map.of()))), "blocks[0].elements must be a list.");
        refusedBlock("blocks[0].elements[1].id is used", part(rectangle("e")), part(rectangle("e")));
        refusedBlock("blocks[0].elements[0].type is not supported.", with(part(rectangle("e")), "type", "Rectangle"));
        // Nothing fills in what a definition leaves out, and the editor cannot read an element without it.
        refusedBlock("blocks[0].elements[0].rotation must be a finite number.", rectangle("e"));
        refusedBlock("blocks[0].elements[0].x must be a finite number.", with(part(rectangle("e")), "x", "5"));
        refusedBlock("blocks[0].elements[0].locked", with(part(rectangle("e")), "locked", "no"));
        refusedBlock("blocks[0].elements[0]: geometry.scale must be greater than 0.",
            inside(part(insert("e", "b")), "geometry", "scale", 0));

        refusedBlock("a holds itself", part(insert("e", "a")));
        refusedSave(Map.of("blocks", List.of(block("a", part(insert("e", "b"))), block("b", part(insert("e", "a"))))),
            "holds itself");
        refusedSave(Map.of("blocks", chain(EditorBlocks.MAX_DEPTH + 1)), "nested more than 16 deep");
        List<Object> upsideDown = new ArrayList<>(chain(EditorBlocks.MAX_DEPTH + 1));
        java.util.Collections.reverse(upsideDown);
        refusedSave(Map.of("blocks", upsideDown), "nested more than 16 deep");
        refusedSave(Map.of("blocks", List.of(with(block("a"), "note", "x".repeat(EditorBlocks.MAX_BYTES)))), "the limit is");

        refusedElement(inside(insert("e", "a"), "geometry", "blockId", ""), "geometry.blockId");
        refusedElement(inside(insert("e", "a"), "geometry", "scale", -1), "geometry.scale must be greater than 0.");
        refusedElement(inside(insert("e", "a"), "geometry", "mirrored", "yes"), "geometry.mirrored");
        refusedElement(inside(insert("e", "a"), "geometry", "attributes", "P-101"), "geometry.attributes");
        refusedElement(inside(insert("e", "a"), "geometry", "attributes", Map.of("tag", 101)), "geometry.attributes.tag");
        assertThat(save(0, Map.of("blocks", chain(EditorBlocks.MAX_DEPTH))).path("blocks")).hasSize(EditorBlocks.MAX_DEPTH);
    }

    @Test
    void aPublishedRevisionKeepsCadContentAndCanBePutBack() throws Exception {
        data(DEMO_OWNER, post("/processes"), Map.of("workflowId", workflowId, "processName", "Node"));
        JsonNode saved = save(0, Map.of("units", "mm", "blocks", List.of(block("pump", part(rectangle("body")))),
            "layers", List.of(Map.of("id", "a", "name", "A", "visible", true, "locked", false)),
            "layouts", List.of(layout("sheet", "Sheet", part(rectangle("frame"))))),
            with(dimension("dim-1"), "layerId", "a", "note", "keep me"), polyline("poly-1"), insert("pump-1", "pump"));
        JsonNode first = data(DEMO_OWNER, post("/workflows/" + workflowId + "/revisions"), null);
        JsonNode frozen = first.path("snapshot").path("editorDocument");
        assertThat(content(frozen)).isEqualTo(content(saved));

        JsonNode plain = save(saved.path("version").asInt(), Map.of("layouts", List.of()), rectangle("shape-1"));
        JsonNode second = data(DEMO_OWNER, post("/workflows/" + workflowId + "/revisions"), null);
        assertThat(names(second.path("snapshot").path("editorDocument")))
            .containsExactly("schemaVersion", "camera", "nextElementSeq", "version", "versionNonce", "elements", "layouts");
        JsonNode compared = data(DEMO_OWNER, get("/workflows/" + workflowId + "/revisions/compare")
            .param("fromRevisionId", first.path("workflowRevisionId").asText())
            .param("toRevisionId", second.path("workflowRevisionId").asText()), null);
        List<String> paths = new ArrayList<>();
        compared.path("changes").forEach(change -> paths.add(change.path("path").asText()));
        assertThat(paths).contains("/units", "/layers", "/blocks", "/layouts/0");

        // There is no restore call of its own: a client puts the revision's document back with a whole save.
        JsonNode restored = putBack(frozen, plain.path("version").asInt());
        assertThat(content(restored)).isEqualTo(content(saved));
        assertThat(restored.path("schemaVersion").asInt()).isEqualTo(6);
    }

    @Test
    void layoutsAreStoredAndKeptWhenASaveDoesNotNameThem() throws Exception {
        List<Object> layouts = List.of(layout("l1", "A3 plan", part(rectangle("frame"))),
            with(layout("l2", "Detail"), "paper", Map.of("width", 500, "height", 300), "viewports", List.of()));
        JsonNode saved = save(0, Map.of("schemaVersion", 6, "layouts", layouts), rectangle("shape-1"));
        assertThat(saved.path("schemaVersion").asInt()).isEqualTo(6);
        assertThat(saved.path("layouts")).isEqualTo(json(layouts));
        assertThat(document()).isEqualTo(saved);
        assertThat(jdbc.queryForObject("select extra_json::text from workflow_editor_document where workflow_id = ?",
            String.class, workflowId)).isNull();

        // A screen that does not know layouts saves without them, and an element change does not touch them.
        JsonNode kept = save(saved.path("version").asInt(), Map.of(), rectangle("shape-1"));
        assertThat(kept.path("layouts")).isEqualTo(saved.path("layouts"));
        assertThat(kept.path("schemaVersion").asInt()).isEqualTo(6);
        JsonNode changed = data(DEMO_OWNER, patch(path() + "/elements"),
            Map.of("changes", List.of(Map.of("element", rectangle("shape-2")))));
        assertThat(changed.path("layouts")).isEqualTo(saved.path("layouts"));
        assertThat(changed.path("schemaVersion").asInt()).isEqualTo(6);

        JsonNode removed = save(changed.path("version").asInt(), Map.of("layouts", List.of()), rectangle("shape-1"));
        // Removed is not the same as never there: the empty list stays.
        assertThat(removed.path("layouts")).isEqualTo(json(List.of()));
        assertThat(removed.path("schemaVersion").asInt()).isEqualTo(1);
        assertThat(save(removed.path("version").asInt(), Map.of(), rectangle("shape-1")).path("layouts"))
            .isEqualTo(json(List.of()));
    }

    @Test
    void anElementIdNamesOneElementOfTheModelAndTheLayouts() throws Exception {
        List<Object> layouts = List.of(with(layout("l1", "Sheet", part(rectangle("frame"))), "note", "kept"));
        Map<String, Object> body = new HashMap<>(Map.of("expectedVersion", 0, "layouts", layouts,
            "elements", List.of(rectangle("frame"))));
        assertRefused(call(DEMO_OWNER, put(path()), body), "frame is used on a layout.");
        JsonNode saved = save(0, Map.of("layouts", layouts), rectangle("shape-1"));
        assertThat(saved.path("layouts").get(0).path("note").asText()).isEqualTo("kept");

        call(DEMO_OWNER, patch(path() + "/elements"),
            Map.of("changes", List.of(Map.of("element", rectangle("frame"))))).andExpect(status().isConflict());
        body.put("expectedVersion", saved.path("version").asInt());
        body.remove("layouts");
        call(DEMO_OWNER, put(path()), body).andExpect(status().isConflict());
        assertThat(document()).isEqualTo(saved);
    }

    @Test
    void aDimensionStyleMakesTheDocumentVersion2And6OnlyWhenItRewritesValues() throws Exception {
        Map<String, Object> plain = Map.of("id", "plain", "name", "Plain", "textHeight", 3);
        Map<String, Object> feet = Map.of("id", "feet", "name", "Feet", "textHeight", 3, "factor", 0.5);
        JsonNode styled = save(0, Map.of("dimensionStyles", List.of(plain, feet)), rectangle("shape-1"));
        assertThat(styled.path("schemaVersion").asInt()).isEqualTo(2);
        assertThat(styled.path("dimensionStyles")).isEqualTo(json(List.of(plain, feet)));
        JsonNode drawnPlain = save(styled.path("version").asInt(), Map.of("dimensionStyles", List.of(plain, feet)),
            inside(dimension("dim-1"), "geometry", "styleId", "plain"));
        assertThat(drawnPlain.path("schemaVersion").asInt()).isEqualTo(2);
        JsonNode drawnFeet = data(DEMO_OWNER, patch(path() + "/elements"),
            Map.of("changes", List.of(Map.of("element", inside(dimension("dim-2"), "geometry", "styleId", "feet")))));
        assertThat(drawnFeet.path("schemaVersion").asInt()).isEqualTo(6);
        JsonNode inBlock = save(drawnFeet.path("version").asInt(), Map.of("dimensionStyles", List.of(feet),
            "blocks", List.of(block("b", part(inside(dimension("in"), "geometry", "styleId", "feet"))))));
        assertThat(inBlock.path("schemaVersion").asInt()).isEqualTo(6);
    }

    @Test
    void aDimensionThatRewritesItsOwnNumberMakesTheDocumentVersion6() throws Exception {
        JsonNode plain = save(0, Map.of(), dimension("dim-1"), inside(leader("note"), "style", "prefix", "R"));
        assertThat(plain.path("schemaVersion").asInt()).isEqualTo(3);
        int version = plain.path("version").asInt();
        for (Map.Entry<String, Object> own : Map.<String, Object>of("factor", 0.5, "prefix", "R", "suffix", "mm").entrySet()) {
            JsonNode held = save(version, Map.of(), inside(dimension("dim-1"), "style", own.getKey(), own.getValue()));
            assertThat(held.path("schemaVersion").asInt()).as(own.getKey()).isEqualTo(6);
            version = held.path("version").asInt();
        }
        // The dimension taken away takes the need with it.
        JsonNode removed = data(DEMO_OWNER, patch(path() + "/elements"),
            Map.of("changes", List.of(Map.of("deleteId", "dim-1", "baseVersion", 4))));
        assertThat(removed.path("schemaVersion").asInt()).isEqualTo(1);
        JsonNode inBlock = save(removed.path("version").asInt(), Map.of("blocks",
            List.of(block("b", part(inside(dimension("in"), "style", "suffix", "mm"))))));
        assertThat(inBlock.path("schemaVersion").asInt()).isEqualTo(6);
    }

    @Test
    void wrongLayoutsAreRefusedByName() throws Exception {
        refusedSave(Map.of("layouts", "sheet"), "layouts must be a list.");
        refusedSave(Map.of("layouts", List.of("sheet")), "layouts[0] must be a JSON object.");
        refusedLayouts("layouts[1].id is used by another layout.", layout("a", "A"), layout("a", "B"));
        refusedLayouts("layouts[1].name is used by another layout.", layout("a", "A"), layout("b", "A"));
        refusedLayouts("layouts[0].paper must be one of", with(layout("a", "A"), "paper", "B5"));
        refusedLayouts("layouts[0].paper.height", with(layout("a", "A"), "paper", Map.of("width", 100)));
        refusedLayouts("layouts[0].landscape", with(layout("a", "A"), "landscape", "yes"));
        refusedLayouts("layouts[0].viewports must be a list.", with(layout("a", "A"), "viewports", Map.of()));
        Map<String, Object> viewport = viewport("v");
        refusedLayouts("layouts[0].viewports[1].id is used", with(layout("a", "A"), "viewports", List.of(viewport, viewport)));
        refusedLayouts("layouts[0].viewports[0].scale must be greater than 0.",
            with(layout("a", "A"), "viewports", List.of(with(viewport, "scale", 0))));
        refusedLayouts("layouts[0].viewports[0].center", with(layout("a", "A"), "viewports", List.of(with(viewport, "center", 1))));
        refusedLayouts("layouts[0].viewports[0].hiddenLayerIds",
            with(layout("a", "A"), "viewports", List.of(with(viewport, "hiddenLayerIds", List.of(1)))));
        refusedLayouts("layouts[0].elements[0].type is not supported.",
            layout("a", "A", with(part(rectangle("e")), "type", "cloud")));
        refusedLayouts("layouts[0].elements[1].id is used by another element of the layout.",
            layout("a", "A", part(rectangle("e")), part(rectangle("e"))));
        refusedLayouts("layouts[0].elements[0].rotation", layout("a", "A", rectangle("e")));
        refusedSave(Map.of("layouts", Collections.nCopies(EditorLayouts.MAX_LAYOUTS + 1, layout("a", "A"))),
            "a drawing holds at most 32.");
        refusedLayouts("layouts[0].viewports: a layout holds at most 32.", with(layout("a", "A"), "viewports",
            Collections.nCopies(EditorLayouts.MAX_VIEWPORTS + 1, viewport("v"))));
        refusedLayouts("the element id e is used in two layouts.", layout("a", "A", part(rectangle("e"))),
            layout("b", "B", part(rectangle("e"))));
        refusedLayouts("the limit is", with(layout("a", "A"), "note", "x".repeat(EditorLayouts.MAX_BYTES)));
        assertThat(document().has("layouts")).isFalse();
    }

    @Test
    void aLeaderWithABlankNoteOrNoneIsSaved() throws Exception {
        JsonNode saved = save(0, Map.of(), inside(leader("blank"), "geometry", "text", ""),
            inside(leader("spaces"), "geometry", "text", "  "), leader("tip"));
        assertThat(saved.path("elements")).hasSize(3);
        assertThat(saved.path("elements").get(0).path("geometry").path("text").asText()).isEmpty();
    }

    private void refusedLayouts(String message, Object... layouts) throws Exception {
        refusedSave(Map.of("layouts", List.of(layouts)), message);
    }

    private static Map<String, Object> viewport(String id) {
        return Map.of("id", id, "x", 10, "y", 10, "width", 200, "height", 150, "center", Map.of("x", 0, "y", 0), "scale", 50);
    }

    @SafeVarargs
    private static Map<String, Object> layout(String id, String name, Map<String, Object>... elements) {
        return Map.of("id", id, "name", name, "paper", "A3", "landscape", true, "viewports", List.of(viewport("v1")),
            "elements", List.of(elements));
    }

    private String path() {
        return "/workflows/" + workflowId + "/editor-document";
    }

    private JsonNode document() throws Exception {
        return data(DEMO_OWNER, get(path()), null);
    }

    @SafeVarargs
    private JsonNode save(int expectedVersion, Map<String, Object> fields, Map<String, Object>... elements) throws Exception {
        Map<String, Object> body = new HashMap<>(fields);
        body.put("expectedVersion", expectedVersion);
        body.put("elements", List.of(elements));
        return data(DEMO_OWNER, put(path()), body);
    }

    private JsonNode putBack(JsonNode document, int expectedVersion) throws Exception {
        Map<String, Object> body = new HashMap<>();
        document.fields().forEachRemaining(field -> body.put(field.getKey(), field.getValue()));
        body.put("expectedVersion", expectedVersion);
        return data(DEMO_OWNER, put(path()), body);
    }

    /** The document without the versions that rise with each save. */
    private static JsonNode content(JsonNode document) {
        var copy = (com.fasterxml.jackson.databind.node.ObjectNode) document.deepCopy();
        copy.remove(List.of("version", "versionNonce"));
        copy.path("elements").forEach(element ->
            ((com.fasterxml.jackson.databind.node.ObjectNode) element).remove(List.of("version", "versionNonce")));
        return copy;
    }

    private void refused(Map<String, Object> changes, String message) throws Exception {
        assertRefused(call(DEMO_OWNER, patch(path() + "/elements"), changes), message);
    }

    private void refusedElement(Map<String, Object> element, String message) throws Exception {
        refused(Map.of("changes", List.of(Map.of("element", element))), message);
    }

    private void refusedSave(Map<String, Object> fields, String message) throws Exception {
        Map<String, Object> body = new HashMap<>(fields);
        body.put("expectedVersion", 0);
        body.put("elements", List.of());
        assertRefused(call(DEMO_OWNER, put(path()), body), message);
    }

    @SafeVarargs
    private void refusedBlock(String message, Map<String, Object>... elements) throws Exception {
        refusedSave(Map.of("blocks", List.of(block("a", elements))), message);
    }

    private void assertRefused(ResultActions result, String message) throws Exception {
        var response = result.andExpect(status().isBadRequest()).andReturn().getResponse();
        assertThat(mapper.readTree(response.getContentAsString()).path("message").asText()).contains(message);
    }

    private JsonNode json(Object value) throws Exception {
        return mapper.readTree(mapper.writeValueAsString(value));
    }

    private static List<String> names(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.fieldNames().forEachRemaining(names::add);
        return names;
    }

    private static Map<String, Object> with(Map<String, Object> map, Object... pairs) {
        Map<String, Object> copy = new HashMap<>(map);
        for (int index = 0; index < pairs.length; index += 2) {
            copy.put((String) pairs[index], pairs[index + 1]);
        }
        return copy;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> inside(Map<String, Object> element, String part, String key, Object value) {
        return with(element, part, with((Map<String, Object>) element.get(part), key, value));
    }

    private static Map<String, Object> element(String id, String type, Map<String, Object> geometry, Map<String, Object> style) {
        return Map.of("id", id, "type", type, "x", 0, "y", 0, "width", 100, "height", 60, "geometry", geometry, "style", style);
    }

    private static Map<String, Object> rectangle(String id) {
        return element(id, "rectangle", Map.of("cornerRadius", 0), Map.of("fill", "#ffffff"));
    }

    private static Map<String, Object> hatched(String id) {
        return inside(rectangle(id), "style", "hatch", Map.of("pattern", "cross", "angle", 45, "spacing", 8, "color", "#64748b"));
    }

    private static Map<String, Object> insert(String id, String blockId) {
        return element(id, "insert", Map.of("blockId", blockId, "scale", 1.5), Map.of());
    }

    /** An element inside a block, with every field an element has. */
    private static Map<String, Object> part(Map<String, Object> element) {
        return with(element, "rotation", 0, "opacity", 1, "parentId", null, "locked", false, "hidden", false, "order", 1);
    }

    @SafeVarargs
    private static Map<String, Object> block(String id, Map<String, Object>... elements) {
        return Map.of("id", id, "name", id, "base", Map.of("x", 0, "y", 0), "elements", List.of(elements));
    }

    /** Blocks b1 to bN, each holding the next; the last is empty. */
    private static List<Object> chain(int length) {
        List<Object> blocks = new ArrayList<>();
        for (int index = 1; index < length; index++) {
            blocks.add(block("b" + index, part(insert("e", "b" + (index + 1)))));
        }
        blocks.add(block("b" + length));
        return blocks;
    }

    private static Map<String, Object> dimension(String id) {
        return element(id, "dimension",
            Map.of("kind", "linear", "axis", "horizontal", "from", Map.of("x", 0, "y", 0), "to", Map.of("x", 100, "y", 0),
                "offset", -20, "text", "100", "precision", 1),
            Map.of("stroke", "#111827", "strokeWidth", 1, "strokeStyle", "solid", "color", "#111827", "fontFamily", "Inter",
                "fontSize", 14, "opacity", 1));
    }

    private static Map<String, Object> radius(String id) {
        return with(inside(dimension(id), "geometry", "kind", "radius"), "geometry", Map.of("kind", "radius",
            "from", Map.of("x", 50, "y", 30), "to", Map.of("x", 80, "y", 30), "offset", 0));
    }

    private static Map<String, Object> angular(String id) {
        return with(dimension(id), "geometry", Map.of("kind", "angular", "vertex", Map.of("x", 0, "y", 0),
            "from", Map.of("x", 100, "y", 0), "to", Map.of("x", 0, "y", 100), "offset", 40));
    }

    /** A table with a title across its first row. */
    private static Map<String, Object> table(String id) {
        return grid(id, List.of(40, 60.5), List.of(20, 20), List.of(
            Map.of("row", 0, "col", 0, "colSpan", 2, "text", "부품표", "align", "center"),
            Map.of("row", 1, "col", 1, "text", "2\n개")));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> grid(String id, List<?> columns, List<?> rows, List<?> cells) {
        return element(id, "table", Map.of("columns", columns, "rows", rows, "cells", cells),
            with((Map<String, Object>) dimension(id).get("style"), "fill", "#ffffff"));
    }

    private static Map<String, Object> point(String id) {
        return Map.of("id", id, "type", "point", "x", 5, "y", 6, "width", 0, "height", 0, "geometry", Map.of(),
            "style", Map.of("stroke", "#111827", "strokeWidth", 1, "strokeStyle", "solid", "opacity", 1));
    }

    private static Map<String, Object> construction(String id, String type) {
        return element(id, type, Map.of("points", List.of(Map.of("x", 0, "y", 0), Map.of("x", 100, "y", 60))),
            Map.of("stroke", "#111827", "strokeWidth", 1, "strokeStyle", "dashed", "opacity", 1, "startArrow", "none",
                "endArrow", "none"));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> leader(String id) {
        return element(id, "leader",
            Map.of("points", List.of(Map.of("x", 0, "y", 0), Map.of("x", 60, "y", -40)), "text", "M8\n4 holes", "arrow", "arrow"),
            (Map<String, Object>) dimension(id).get("style"));
    }

    private static Map<String, Object> polyline(String id) {
        return element(id, "polyline",
            Map.of("points", List.of(Map.of("x", 0, "y", 0, "bulge", 0.5), Map.of("x", 100, "y", 0)), "closed", false),
            Map.of("fill", "#ffffff", "stroke", "#111827", "strokeWidth", 1, "strokeStyle", "solid", "opacity", 1));
    }

    /** A new member of the demo project with the given role. */
    private String member(String role) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), DEMO_PROJECT, id, role);
        return id;
    }

    private ResultActions call(String userId, MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        }
        return mockMvc.perform(request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(userId)));
    }

    private JsonNode data(String userId, MockHttpServletRequestBuilder request, Object body) throws Exception {
        var response = call(userId, request, body).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertThat(response.getStatus()).as(parsed.path("message").asText()).isEqualTo(200);
        return parsed.path("data");
    }
}
