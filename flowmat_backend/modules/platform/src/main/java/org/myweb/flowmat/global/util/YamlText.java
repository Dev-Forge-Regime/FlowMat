package org.myweb.flowmat.global.util;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;
import com.fasterxml.jackson.dataformat.yaml.YAMLGenerator;
import com.fasterxml.jackson.dataformat.yaml.YAMLMapper;

/**
 * The YAML form of an exported document (ADR-079 decision 8: JSON, then YAML). It writes the same tree as the JSON form:
 * the same keys in the same order, strings always quoted so that "1", "true" or "null" stay strings, and numbers as
 * they are. Reading it back with a YAML parser gives the JSON form's tree.
 */
public final class YamlText {
    private static final YAMLMapper MAPPER = new YAMLMapper(YAMLFactory.builder()
        .disable(YAMLGenerator.Feature.MINIMIZE_QUOTES)
        .disable(YAMLGenerator.Feature.SPLIT_LINES)
        .build());

    private YamlText() {
    }

    public static String write(JsonNode document) {
        try {
            return MAPPER.writeValueAsString(document);
        } catch (JsonProcessingException failed) {
            throw new IllegalStateException("The document could not be written as YAML.", failed);
        }
    }
}
