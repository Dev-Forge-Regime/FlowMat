package org.myweb.flowmat.domain.workflow.editor.application;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.StorableText;

/** Checks of JSON values of the drawing layer; each 400 names the field. */
final class EditorFields {

    private EditorFields() {
    }

    static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }

    /** A value that was sent: JSON null stands for a field that was not. */
    static JsonNode present(JsonNode value) {
        return value == null || value.isNull() ? null : value;
    }

    static String text(JsonNode value, String field) {
        if (value == null || !value.isTextual() || value.textValue().isBlank()) {
            throw bad(field + " must be a non-empty string.");
        }
        StorableText.require(value.textValue(), field);
        return value.textValue();
    }

    static String oneOf(JsonNode value, String field, String... allowed) {
        if (value == null || !value.isTextual() || !Arrays.asList(allowed).contains(value.textValue())) {
            throw bad(field + " must be one of " + String.join(", ", allowed) + ".");
        }
        return value.textValue();
    }

    static void lineType(JsonNode value, String field) {
        oneOf(value, field, "solid", "dashed", "dotted", "dashdot");
    }

    static double number(JsonNode value, String field) {
        if (value == null || !value.isNumber() || !Double.isFinite(value.doubleValue())) {
            throw bad(field + " must be a finite number.");
        }
        return value.doubleValue();
    }

    static void nonNegative(JsonNode value, String field) {
        if (number(value, field) < 0) {
            throw bad(field + " must be 0 or more.");
        }
    }

    static void bool(JsonNode value, String field) {
        if (value == null || !value.isBoolean()) {
            throw bad(field + " must be true or false.");
        }
    }

    static void point(JsonNode value, String field) {
        if (value == null || !value.isObject()) {
            throw bad(field + " must be a point {x, y}.");
        }
        number(value.get("x"), field + ".x");
        number(value.get("y"), field + ".y");
    }

    static void layers(JsonNode layers) {
        if (!layers.isArray()) {
            throw bad("layers must be a list.");
        }
        Set<String> ids = new HashSet<>();
        for (int index = 0; index < layers.size(); index++) {
            String field = "layers[" + index + "]";
            JsonNode layer = layers.get(index);
            if (!layer.isObject()) {
                throw bad(field + " must be a JSON object.");
            }
            if (!ids.add(text(layer.get("id"), field + ".id"))) {
                throw bad(field + ".id is used by another layer.");
            }
            text(layer.get("name"), field + ".name");
            bool(layer.get("visible"), field + ".visible");
            bool(layer.get("locked"), field + ".locked");
            if (layer.has("color")) {
                text(layer.get("color"), field + ".color");
            }
            if (layer.has("lineType")) {
                lineType(layer.get("lineType"), field + ".lineType");
            }
            if (layer.has("lineWeight")) {
                nonNegative(layer.get("lineWeight"), field + ".lineWeight");
            }
        }
        storable(layers, "layers");
    }

    static void byLayer(JsonNode byLayer) {
        if (!byLayer.isObject()) {
            throw bad("byLayer must be a JSON object.");
        }
        for (String key : new String[] {"color", "lineType", "lineWeight"}) {
            if (byLayer.has(key)) {
                bool(byLayer.get(key), "byLayer." + key);
            }
        }
        storable(byLayer, "byLayer");
    }

    /** Every name and text inside is something the database can store. */
    static void storable(JsonNode value, String field) {
        if (value == null) {
            return;
        }
        if (value.isTextual()) {
            StorableText.require(value.textValue(), field);
        }
        value.fieldNames().forEachRemaining(name -> StorableText.require(name, field));
        value.forEach(child -> storable(child, field));
    }
}
