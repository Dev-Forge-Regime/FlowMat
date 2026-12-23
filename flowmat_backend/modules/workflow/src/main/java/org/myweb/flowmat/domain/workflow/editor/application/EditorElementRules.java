package org.myweb.flowmat.domain.workflow.editor.application;

import static java.util.Map.entry;
import static org.myweb.flowmat.domain.workflow.editor.application.EditorFields.bad;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.BitSet;
import java.util.Map;
import org.myweb.flowmat.domain.workflow.editor.api.dto.request.EditorElementRequest;

/**
 * The element types of the drawing layer and what each needs beyond the fields all elements have. A new type is added here
 * (and to the database's {@code element_type} check).
 */
final class EditorElementRules {

    private record Type(int version, Rule rule) {
    }

    @FunctionalInterface
    private interface Rule {
        void check(JsonNode geometry, JsonNode style);
    }

    static final String INSERT = "insert";

    private static final Rule NOTHING = (geometry, style) -> {
    };

    /** {@code version}: the oldest document version whose editors read the type. */
    private static final Map<String, Type> TYPES = Map.ofEntries(
        entry("rectangle", new Type(1, NOTHING)),
        entry("ellipse", new Type(1, NOTHING)),
        entry("text", new Type(1, NOTHING)),
        entry("polygon", new Type(1, (geometry, style) -> requireArray(geometry, "points", "polygon requires geometry.points."))),
        entry("freehand", new Type(1, (geometry, style) -> requireArray(geometry, "points", "freehand requires geometry.points."))),
        entry("line", new Type(1, (geometry, style) -> {
            requireObject(geometry, "start", "line requires geometry.start.");
            requireObject(geometry, "end", "line requires geometry.end.");
        })),
        entry("group", new Type(1, (geometry, style) -> requireArray(geometry, "childIds", "group requires geometry.childIds."))),
        entry("dimension", new Type(2, EditorElementRules::dimension)),
        entry("polyline", new Type(2, EditorElementRules::polyline)),
        entry(INSERT, new Type(2, EditorElementRules::insert)),
        entry("leader", new Type(3, EditorElementRules::leader)),
        entry("point", new Type(4, (geometry, style) -> lineStyle(style))),
        entry("xline", new Type(4, EditorElementRules::constructionLine)),
        entry("ray", new Type(4, EditorElementRules::constructionLine)),
        entry("table", new Type(5, EditorElementRules::table))
    );

    private EditorElementRules() {
    }

    static boolean supports(String type) {
        return TYPES.containsKey(type);
    }

    /** A stored element can have a type this server does not know: the database allows it, or a newer server wrote it. */
    static int version(String type) {
        Type known = TYPES.get(type);
        if (known == null) {
            throw bad("The drawing holds an element of a type this server does not know: " + type + ".");
        }
        return known.version();
    }

    static boolean isDrafting(String type) {
        return version(type) > 1;
    }

    static void check(String type, EditorElementRequest element) {
        TYPES.get(type).rule().check(element.geometry(), element.style());
        JsonNode hatch = at(element.style(), "hatch");
        if (hatch != null) {
            hatch(hatch);
        }
        if (at(element.style(), "lineWeight") != null) {
            EditorFields.nonNegative(at(element.style(), "lineWeight"), "style.lineWeight");
        }
    }

    /** Whether a style of any type holds something that makes the document version 2, as the editor package decides it. */
    static boolean isDraftingStyle(JsonNode style) {
        return at(style, "hatch") != null || at(style, "lineWeight") != null
            || "dashdot".equals(style.path("strokeStyle").textValue());
    }

    /** The fill pattern of a closed shape; a style that has one makes the document version 2. */
    private static void hatch(JsonNode hatch) {
        if (!hatch.isObject()) {
            throw bad("style.hatch must be a JSON object.");
        }
        EditorFields.oneOf(hatch.get("pattern"), "style.hatch.pattern", "lines", "cross");
        EditorFields.number(hatch.get("angle"), "style.hatch.angle");
        if (EditorFields.number(hatch.get("spacing"), "style.hatch.spacing") <= 0) {
            throw bad("style.hatch.spacing must be greater than 0.");
        }
        if (hatch.has("color")) {
            EditorFields.text(hatch.get("color"), "style.hatch.color");
        }
        EditorFields.storable(hatch, "style.hatch");
    }

    private static void dimension(JsonNode geometry, JsonNode style) {
        // The kinds are checked here only, not by the database, so a new one needs no migration.
        String kind = EditorFields.oneOf(at(geometry, "kind"), "geometry.kind", "linear", "aligned", "radius", "angular");
        if ("linear".equals(kind)) {
            EditorFields.oneOf(at(geometry, "axis"), "geometry.axis", "horizontal", "vertical");
        }
        if ("angular".equals(kind)) {
            EditorFields.point(at(geometry, "vertex"), "geometry.vertex");
        }
        EditorFields.point(at(geometry, "from"), "geometry.from");
        EditorFields.point(at(geometry, "to"), "geometry.to");
        EditorFields.number(at(geometry, "offset"), "geometry.offset");
        if (at(geometry, "text") != null) {
            EditorFields.text(at(geometry, "text"), "geometry.text");
        }
        if (at(geometry, "precision") != null) {
            EditorFields.nonNegative(at(geometry, "precision"), "geometry.precision");
        }
        annotation(style);
    }

    /** A line from an arrow tip to a note: the first point is the tip. */
    private static void leader(JsonNode geometry, JsonNode style) {
        points(geometry);
        JsonNode text = at(geometry, "text");
        if (text != null && !text.isTextual()) {
            throw bad("geometry.text must be a string.");
        }
        if (at(geometry, "arrow") != null) {
            EditorFields.oneOf(at(geometry, "arrow"), "geometry.arrow", "arrow", "none");
        }
        annotation(style);
    }

    /** A line without an end: its base (a ray's start) and another point it goes through. */
    private static void constructionLine(JsonNode geometry, JsonNode style) {
        JsonNode points = at(geometry, "points");
        if (points == null || !points.isArray() || points.size() != 2) {
            throw bad("geometry.points must be a list of 2 points.");
        }
        EditorFields.point(points.get(0), "geometry.points[0]");
        EditorFields.point(points.get(1), "geometry.points[1]");
        if (points.get(0).get("x").doubleValue() == points.get(1).get("x").doubleValue()
            && points.get(0).get("y").doubleValue() == points.get(1).get("y").doubleValue()) {
            throw bad("geometry.points must be two different points.");
        }
        lineStyle(style);
    }

    /** The most a table holds, as the editor package's TABLE_LIMITS. */
    static final int TABLE_COLUMNS = 100;
    static final int TABLE_ROWS = 500;
    static final int TABLE_CELLS = 5000;
    /** Characters of a cell's text, counted as the editor counts them (UTF-16 units). */
    static final int TABLE_TEXT = 2000;

    /**
     * A table as the editor package's {@code tableProblem} accepts it: column widths, row heights and the cells that say
     * or span something. Its box is what the widths and heights add up to; the editor works that out itself.
     */
    private static void table(JsonNode geometry, JsonNode style) {
        int columns = sizes(at(geometry, "columns"), "geometry.columns", TABLE_COLUMNS);
        int rows = sizes(at(geometry, "rows"), "geometry.rows", TABLE_ROWS);
        if ((long) columns * rows > TABLE_CELLS) {
            throw bad("geometry: a table holds at most " + TABLE_CELLS + " cells.");
        }
        cells(at(geometry, "cells"), columns, rows);
        annotation(style);
        if (at(style, "fill") != null) {
            EditorFields.text(at(style, "fill"), "style.fill");
        }
    }

    private static int sizes(JsonNode sizes, String field, int most) {
        if (sizes == null || !sizes.isArray() || sizes.isEmpty() || sizes.size() > most) {
            throw bad(field + " must be a list of 1 to " + most + " sizes above 0.");
        }
        for (int index = 0; index < sizes.size(); index++) {
            if (EditorFields.number(sizes.get(index), field + "[" + index + "]") <= 0) {
                throw bad(field + "[" + index + "] must be greater than 0.");
            }
        }
        return sizes.size();
    }

    private static void cells(JsonNode cells, int columns, int rows) {
        if (cells == null || !cells.isArray()) {
            throw bad("geometry.cells must be a list.");
        }
        BitSet taken = new BitSet(columns * rows);
        for (int index = 0; index < cells.size(); index++) {
            String field = "geometry.cells[" + index + "]";
            JsonNode cell = cells.get(index);
            if (!cell.isObject()) {
                throw bad(field + " must be a JSON object.");
            }
            int row = whole(cell.get("row"), field + ".row", 0, rows - 1);
            int col = whole(cell.get("col"), field + ".col", 0, columns - 1);
            int rowSpan = cell.has("rowSpan") ? whole(cell.get("rowSpan"), field + ".rowSpan", 1, rows - row) : 1;
            int colSpan = cell.has("colSpan") ? whole(cell.get("colSpan"), field + ".colSpan", 1, columns - col) : 1;
            JsonNode text = cell.get("text");
            if (text == null || !text.isTextual() || text.textValue().length() > TABLE_TEXT) {
                throw bad(field + ".text must be a string of at most " + TABLE_TEXT + " characters.");
            }
            if (cell.has("align")) {
                EditorFields.oneOf(cell.get("align"), field + ".align", "left", "center", "right");
            }
            for (int r = row; r < row + rowSpan; r++) {
                for (int c = col; c < col + colSpan; c++) {
                    if (taken.get(r * columns + c)) {
                        throw bad(field + " overlaps another cell.");
                    }
                    taken.set(r * columns + c);
                }
            }
        }
    }

    private static int whole(JsonNode value, String field, int least, int most) {
        double number = EditorFields.number(value, field);
        if (number != Math.floor(number) || number < least || number > most) {
            throw bad(field + " must be a whole number from " + least + " to " + most + ".");
        }
        return (int) number;
    }

    /** The style of a line, as points and construction lines have it. */
    private static void lineStyle(JsonNode style) {
        EditorFields.text(at(style, "stroke"), "style.stroke");
        stroke(style);
        for (String end : new String[] {"startArrow", "endArrow"}) {
            if (at(style, end) != null) {
                EditorFields.oneOf(at(style, end), "style." + end, "none", "arrow");
            }
        }
    }

    /** The style of dimensions and leaders: a line and its text. */
    private static void annotation(JsonNode style) {
        EditorFields.text(at(style, "stroke"), "style.stroke");
        EditorFields.text(at(style, "color"), "style.color");
        EditorFields.text(at(style, "fontFamily"), "style.fontFamily");
        EditorFields.nonNegative(at(style, "fontSize"), "style.fontSize");
        stroke(style);
    }

    private static void polyline(JsonNode geometry, JsonNode style) {
        points(geometry);
        EditorFields.bool(at(geometry, "closed"), "geometry.closed");
        EditorFields.text(at(style, "fill"), "style.fill");
        EditorFields.text(at(style, "stroke"), "style.stroke");
        stroke(style);
    }

    private static void points(JsonNode geometry) {
        JsonNode points = at(geometry, "points");
        if (points == null || !points.isArray() || points.size() < 2) {
            throw bad("geometry.points must be a list of at least 2 points.");
        }
        for (int index = 0; index < points.size(); index++) {
            String field = "geometry.points[" + index + "]";
            EditorFields.point(points.get(index), field);
            if (points.get(index).has("bulge")) {
                EditorFields.number(points.get(index).get("bulge"), field + ".bulge");
            }
        }
    }

    /** A block placed in the drawing. Its block may be missing: the editor then draws a placeholder. */
    private static void insert(JsonNode geometry, JsonNode style) {
        EditorFields.text(at(geometry, "blockId"), "geometry.blockId");
        if (EditorFields.number(at(geometry, "scale"), "geometry.scale") <= 0) {
            throw bad("geometry.scale must be greater than 0.");
        }
        if (at(geometry, "mirrored") != null) {
            EditorFields.bool(at(geometry, "mirrored"), "geometry.mirrored");
        }
        JsonNode attributes = at(geometry, "attributes");
        if (attributes != null) {
            if (!attributes.isObject()) {
                throw bad("geometry.attributes must be a JSON object.");
            }
            attributes.fields().forEachRemaining(attribute -> {
                if (!attribute.getValue().isTextual()) {
                    throw bad("geometry.attributes." + attribute.getKey() + " must be a string.");
                }
            });
        }
    }

    private static void stroke(JsonNode style) {
        EditorFields.nonNegative(at(style, "strokeWidth"), "style.strokeWidth");
        EditorFields.lineType(at(style, "strokeStyle"), "style.strokeStyle");
        double opacity = EditorFields.number(at(style, "opacity"), "style.opacity");
        if (opacity < 0 || opacity > 1) {
            throw bad("style.opacity must be between 0 and 1.");
        }
    }

    private static JsonNode at(JsonNode node, String key) {
        return node == null ? null : node.get(key);
    }

    private static void requireArray(JsonNode geometry, String key, String message) {
        JsonNode value = at(geometry, key);
        if (value == null || !value.isArray()) {
            throw bad(message);
        }
    }

    private static void requireObject(JsonNode geometry, String key, String message) {
        JsonNode value = at(geometry, key);
        if (value == null || !value.isObject()) {
            throw bad(message);
        }
    }
}
