package org.myweb.flowmat.domain.workflow.application.executor;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.List;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.connector.application.publicapi.ConnectorMappingQuery;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorSetting;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.global.exception.BusinessException;

/** What an executor describes (ADR-096) and what it accepts are the same settings. */
class ExecutorSettingsTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void signalSettingsAreAcceptedAtTheirBoundsAndRefusedPastThem() {
        NodeExecutor executor = new SignalTransformExecutor(mapper);
        List<ExecutorSetting> settings = executor.settings();
        ExecutorSetting operation = settings.get(0);
        assertEquals("operation", operation.name());
        for (ExecutorSetting.Choice choice : operation.choices()) {
            List<ExecutorSetting> used = settings.stream()
                .filter(field -> "operation".equals(field.dependsOn()) && field.dependsOnValues().contains(choice.value()))
                .toList();
            ObjectNode config = mapper.createObjectNode().put("operation", choice.value());
            used.forEach(field -> put(config, field, false));
            assertDoesNotThrow(() -> executor.validateConfig(config), config.toString());

            for (ExecutorSetting field : used) {
                ObjectNode without = config.deepCopy();
                without.remove(field.name());
                if (field.required()) assertThrows(BusinessException.class, () -> executor.validateConfig(without), field.name());
                else assertDoesNotThrow(() -> executor.validateConfig(without), field.name());

                ObjectNode wrong = config.deepCopy().put(field.name(), "nonsense");
                assertThrows(BusinessException.class, () -> executor.validateConfig(wrong), field.name());

                if (field.type() == ExecutorSetting.Type.INTEGER) {
                    ObjectNode highest = config.deepCopy();
                    put(highest, field, true);
                    assertDoesNotThrow(() -> executor.validateConfig(highest), highest.toString());
                    for (long outside : new long[] {field.min() - 1, field.max() + 1}) {
                        ObjectNode past = config.deepCopy().put(field.name(), Math.toIntExact(outside));
                        assertThrows(BusinessException.class, () -> executor.validateConfig(past), past.toString());
                    }
                }
            }
            // A field the description gives to another operation is not a setting of this one.
            settings.stream().filter(field -> field.dependsOn() != null && !used.contains(field)).forEach(field -> {
                ObjectNode extra = config.deepCopy();
                put(extra, field, false);
                assertThrows(BusinessException.class, () -> executor.validateConfig(extra), extra.toString());
            });
        }
        ObjectNode unknown = mapper.createObjectNode().put("operation", "nonsense");
        assertThrows(BusinessException.class, () -> executor.validateConfig(unknown));
    }

    @Test
    void dataTransformDescribesEveryFieldItAcceptsAndWhichItNeeds() throws Exception {
        NodeExecutor executor = new DataTransformExecutor(mock(ConnectorMappingQuery.class), mapper);
        ObjectNode config = (ObjectNode) mapper.readTree("""
            {"inputSchema": {"type": "object", "properties": {}},
             "output": {"object": {}},
             "checks": [{"rule": "attrs.rows > 0", "message": "No rows."}]}
            """);
        assertDoesNotThrow(() -> executor.validateConfig(config));
        assertEquals(config.properties().stream().map(java.util.Map.Entry::getKey).collect(Collectors.toSet()),
            executor.settings().stream().map(ExecutorSetting::name).collect(Collectors.toSet()));
        for (ExecutorSetting field : executor.settings()) {
            ObjectNode without = config.deepCopy();
            without.remove(field.name());
            if (field.required()) assertThrows(BusinessException.class, () -> executor.validateConfig(without), field.name());
            else assertDoesNotThrow(() -> executor.validateConfig(without), field.name());
        }
        assertTrue(executor.settings().stream().allMatch(field -> field.type() == ExecutorSetting.Type.JSON));
    }

    private static void put(ObjectNode config, ExecutorSetting field, boolean highest) {
        switch (field.type()) {
            case CHOICE -> config.put(field.name(), field.choices().get(0).value());
            case INTEGER -> config.put(field.name(), Math.toIntExact(highest ? field.max() : field.min()));
            case NUMBER -> config.put(field.name(), 0.5);
            case JSON -> config.putObject(field.name());
        }
    }
}
