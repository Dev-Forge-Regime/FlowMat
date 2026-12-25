package org.myweb.flowmat.domain.workflow.editor.application;

import static org.myweb.flowmat.domain.workflow.editor.application.EditorFields.bad;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import org.myweb.flowmat.global.exception.BusinessException;

/**
 * A drawing's block definitions: {@code {id, name, base, elements}}, whose elements have the shape the API gives elements.
 * They are stored as they were sent, so unlike a drawing's own elements nothing fills in a field that is missing.
 */
final class EditorBlocks {

    /** How deep blocks may hold blocks, as in the editor package. */
    static final int MAX_DEPTH = 16;
    /** Most the definitions of one drawing take. */
    static final int MAX_BYTES = 2 * 1024 * 1024;

    private EditorBlocks() {
    }

    /** {@code element} checks one element as the drawing's own are checked. */
    static void check(JsonNode blocks, Consumer<JsonNode> element) {
        if (!blocks.isArray()) {
            throw bad("blocks must be a list.");
        }
        Map<String, Set<String>> held = new LinkedHashMap<>();
        for (int index = 0; index < blocks.size(); index++) {
            String field = "blocks[" + index + "]";
            JsonNode block = blocks.get(index);
            if (!block.isObject()) {
                throw bad(field + " must be a JSON object.");
            }
            if (held.put(EditorFields.text(block.get("id"), field + ".id"), new HashSet<>()) != null) {
                throw bad(field + ".id is used by another block.");
            }
            EditorFields.text(block.get("name"), field + ".name");
            EditorFields.point(block.get("base"), field + ".base");
            elements(block.get("elements"), field + ".elements", "block", element, held.get(block.get("id").textValue()));
        }
        EditorFields.storable(blocks, "blocks");
        Map<String, Integer> heights = new HashMap<>();
        held.keySet().forEach(id -> height(id, held, heights, new HashSet<>()));
    }

    /**
     * A list of elements kept as it was sent, in a block or a layout ({@code holder}): each has every field an element has
     * and an id of its own in the list. The blocks its inserts place are added to {@code held}.
     */
    static void elements(JsonNode elements, String list, String holder, Consumer<JsonNode> check, Set<String> held) {
        if (elements == null || !elements.isArray()) {
            throw bad(list + " must be a list.");
        }
        Set<String> ids = new HashSet<>();
        for (int index = 0; index < elements.size(); index++) {
            String field = list + "[" + index + "]";
            JsonNode element = elements.get(index);
            if (!element.isObject()) {
                throw bad(field + " must be a JSON object.");
            }
            if (!ids.add(EditorFields.text(element.get("id"), field + ".id"))) {
                throw bad(field + ".id is used by another element of the " + holder + ".");
            }
            String type = EditorFields.text(element.get("type"), field + ".type");
            if (!EditorElementRules.supports(type)) {
                throw bad(field + ".type is not supported.");
            }
            for (String key : List.of("x", "y", "width", "height", "rotation", "opacity", "order")) {
                EditorFields.number(element.get(key), field + "." + key);
            }
            EditorFields.bool(element.get("locked"), field + ".locked");
            EditorFields.bool(element.get("hidden"), field + ".hidden");
            if (EditorFields.present(element.get("parentId")) != null) {
                EditorFields.text(element.get("parentId"), field + ".parentId");
            }
            try {
                check.accept(element);
            } catch (BusinessException refused) {
                throw bad(field + ": " + refused.getMessage());
            }
            if (EditorElementRules.INSERT.equals(type)) {
                held.add(element.get("geometry").get("blockId").textValue());
            }
        }
    }

    /** Levels of blocks from this one down; a block that is not defined is one level, drawn as a placeholder. */
    private static int height(String id, Map<String, Set<String>> held, Map<String, Integer> known, Set<String> open) {
        Integer before = known.get(id);
        if (before != null) {
            return before;
        }
        if (open.size() >= MAX_DEPTH || !open.add(id)) {
            throw tooDeep(id);
        }
        int height = 1;
        for (String inner : held.getOrDefault(id, Set.of())) {
            height = Math.max(height, 1 + height(inner, held, known, open));
        }
        open.remove(id);
        if (height > MAX_DEPTH) {
            throw tooDeep(id);
        }
        known.put(id, height);
        return height;
    }

    private static BusinessException tooDeep(String id) {
        return bad("blocks: " + id + " holds itself, or blocks are nested more than " + MAX_DEPTH + " deep.");
    }
}
