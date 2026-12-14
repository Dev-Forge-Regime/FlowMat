package org.myweb.flowmat.domain.workflow.domain.contract;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;

/**
 * The small interoperable subset of schemaJson supported by workflow ports. Properties and required names are kept in name
 * order, so a check that stops at the first mismatch names the same one every time, here and in the flow kernel (ADR-040).
 *
 * <p>A property is a scalar ({@code string}, {@code number}, {@code boolean}) or a list of one scalar,
 * {@code {"type":"array","items":{"type":"number"}}}, kept as the kind {@code number[]}
 * (docs/architecture/adr/ADR-085-port-list-type.md). A list is not a condition attribute: conditions compare scalars.
 */
public record PortSchema(Map<String, String> properties, Set<String> required) {
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Set<String> TYPES = Set.of("string", "number", "boolean");
    private static final String LIST = "[]";

    public PortSchema {
        properties = Collections.unmodifiableMap(new TreeMap<>(properties));
        required = Collections.unmodifiableSet(new TreeSet<>(required));
    }

    public static PortSchema parse(JsonNode json) {
        if (json == null || json.isNull()) return null;
        if (!json.isObject() || !json.path("type").isTextual()
            || !"object".equals(json.path("type").asText())) {
            throw bad("schemaJson.type must be object.");
        }
        requireStorableJsonText(json);
        JsonNode propertyNodes = json.get("properties");
        if (propertyNodes != null && !propertyNodes.isObject()) {
            throw bad("schemaJson.properties must be an object.");
        }
        Map<String, String> properties = new HashMap<>();
        if (propertyNodes != null) {
            propertyNodes.fields().forEachRemaining(entry -> {
                String name = entry.getKey();
                if (!name.matches("[A-Za-z_][A-Za-z0-9_]*")) {
                    throw bad("schemaJson.properties has invalid name '" + name + "'.");
                }
                properties.put(name, kind(name, entry.getValue()));
            });
        }
        JsonNode requiredNodes = json.get("required");
        if (requiredNodes != null && !requiredNodes.isArray()) {
            throw bad("schemaJson.required must be an array.");
        }
        Set<String> required = new HashSet<>();
        if (requiredNodes != null) {
            for (JsonNode name : requiredNodes) {
                if (!name.isTextual() || !properties.containsKey(name.asText())) {
                    throw bad("schemaJson.required must name a property in schemaJson.properties.");
                }
                required.add(name.asText());
            }
        }
        return new PortSchema(properties, required);
    }

    private static String kind(String name, JsonNode property) {
        String type = typeOf(property);
        if (TYPES.contains(type)) return type;
        if (!"array".equals(type)) {
            throw bad("schemaJson.properties." + name + ".type must be string, number, boolean, or array.");
        }
        String item = typeOf(property.get("items"));
        if (!TYPES.contains(item)) {
            throw bad("schemaJson.properties." + name + ".items.type must be string, number, or boolean.");
        }
        return item + LIST;
    }

    private static String typeOf(JsonNode node) {
        return node != null && node.isObject() && node.path("type").isTextual() ? node.path("type").asText() : "";
    }

    /** Whether a kind is a list ({@code number[]}). */
    public static boolean isList(String kind) {
        return kind.endsWith(LIST);
    }

    /** The scalar properties, which a condition may name; a list is not compared (ADR-085). */
    public Set<String> conditionNames() {
        Set<String> names = new TreeSet<>();
        properties.forEach((name, kind) -> {
            if (!isList(kind)) names.add(name);
        });
        return names;
    }

    /** Whether a value has the kind: a scalar of that type, or a list whose every item has the list's type. */
    public static boolean matches(String kind, JsonNode value) {
        if (isList(kind)) {
            if (!value.isArray()) return false;
            String item = kind.substring(0, kind.length() - LIST.length());
            for (JsonNode element : value) {
                if (!matches(item, element)) return false;
            }
            return true;
        }
        return switch (kind) {
            case "string" -> value.isTextual();
            case "number" -> value.isNumber();
            case "boolean" -> value.isBoolean();
            default -> false;
        };
    }

    /** Unknown schema metadata is also stored in jsonb, so its text and keys must be storable. */
    private static void requireStorableJsonText(JsonNode json) {
        ArrayDeque<JsonNode> pending = new ArrayDeque<>();
        pending.add(json);
        while (!pending.isEmpty()) {
            JsonNode node = pending.removeLast();
            if (node.isTextual()) {
                requireStorableText(node.textValue());
            } else if (node.isObject()) {
                node.fields().forEachRemaining(entry -> {
                    requireStorableText(entry.getKey());
                    pending.add(entry.getValue());
                });
            } else if (node.isArray()) {
                node.forEach(pending::add);
            }
        }
    }

    private static void requireStorableText(String text) {
        WorkflowText.requireStorable(text, "schemaJson");
    }

    public static PortSchema parseStored(String json) {
        if (json == null || json.isBlank()) return null;
        try {
            return parse(MAPPER.readTree(json));
        } catch (JsonProcessingException exception) {
            throw bad("Stored schemaJson is not valid JSON.");
        }
    }

    public static void requireCompatible(PortSchema output, PortSchema input) {
        if (output == null || input == null) return;
        for (String name : input.required()) {
            String targetType = input.properties().get(name);
            if (!targetType.equals(output.properties().get(name))) {
                throw bad("Target port needs " + name + " (" + targetType + ").");
            }
        }
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
