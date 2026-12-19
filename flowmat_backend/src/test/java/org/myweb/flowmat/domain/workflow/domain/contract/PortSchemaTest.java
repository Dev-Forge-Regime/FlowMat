package org.myweb.flowmat.domain.workflow.domain.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import org.junit.jupiter.api.Test;

class PortSchemaTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void keepsNamesInOrderSoTheFirstMismatchIsAlwaysTheSame() throws Exception {
        PortSchema input = PortSchema.parse(mapper.readTree("""
            {"type":"object","properties":{"zone":{"type":"string"},"lot":{"type":"string"},"batch":{"type":"number"}},
             "required":["zone","lot","batch"]}
            """));
        PortSchema output = PortSchema.parse(mapper.readTree("""
            {"type":"object","properties":{"zone":{"type":"number"},"lot":{"type":"number"},"batch":{"type":"string"}}}
            """));

        assertThat(List.copyOf(input.properties().keySet())).containsExactly("batch", "lot", "zone");
        assertThat(List.copyOf(input.required())).containsExactly("batch", "lot", "zone");
        assertThatThrownBy(() -> PortSchema.requireCompatible(output, input)).hasMessage("Target port needs batch (number).");
    }

    @Test
    void aListHasOneScalarItemTypeIsCheckedItemByItemAndIsNoConditionAttribute() throws Exception {
        PortSchema signal = PortSchema.parse(mapper.readTree("""
            {"type":"object","properties":{"samples":{"type":"array","items":{"type":"number"}},"rate":{"type":"number"}},
             "required":["samples"]}
            """));
        assertThat(signal.properties()).containsEntry("samples", "number[]").containsEntry("rate", "number");
        assertThat(signal.conditionNames()).containsExactly("rate");
        assertThat(PortSchema.matches("number[]", mapper.readTree("[1, 2.5, -3]"))).isTrue();
        assertThat(PortSchema.matches("number[]", mapper.readTree("[]"))).isTrue();
        assertThat(PortSchema.matches("number[]", mapper.readTree("[1, \"2\"]"))).isFalse();
        assertThat(PortSchema.matches("number[]", mapper.readTree("1"))).isFalse();

        PortSchema text = PortSchema.parse(mapper.readTree("""
            {"type":"object","properties":{"samples":{"type":"array","items":{"type":"string"}}},"required":["samples"]}
            """));
        assertThatThrownBy(() -> PortSchema.requireCompatible(signal, text)).hasMessage("Target port needs samples (string[]).");
        assertThatThrownBy(() -> PortSchema.parse(mapper.readTree("""
            {"type":"object","properties":{"rows":{"type":"array"}}}
            """))).hasMessage("schemaJson.properties.rows.items.type must be string, number, or boolean.");
        assertThatThrownBy(() -> PortSchema.parse(mapper.readTree("""
            {"type":"object","properties":{"rows":{"type":"object"}}}
            """))).hasMessage("schemaJson.properties.rows.type must be string, number, boolean, or array.");
    }
}
