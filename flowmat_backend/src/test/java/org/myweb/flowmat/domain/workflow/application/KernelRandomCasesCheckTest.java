package org.myweb.flowmat.domain.workflow.application;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.workflow.domain.expression.ConditionExpression;
import org.myweb.flowmat.flowkernel.FlowKernelFixtures;
import org.myweb.flowmat.flowkernel.KernelRandomCases;
import org.myweb.flowmat.global.exception.BusinessException;

/** The draft check and the condition language against the flow kernel on random inputs ({@link KernelRandomCases}). */
class KernelRandomCasesCheckTest {

    @Test
    void checksAsTheKernelDoes() {
        KernelRandomCases cases = new KernelRandomCases("flows");
        for (JsonNode entry : cases.read()) {
            JsonNode graph = entry.get("graph");
            // A message can write a far number out in full; a port always has a process in its table.
            if (KernelRandomCases.far(graph.toString()) || portWithoutProcess(graph)) continue;
            cases.same("check", FlowKernelFixtures.MAPPER.valueToTree(FlowKernelFixtureTest.answer(graph)), entry.get("check"), graph);
        }
        cases.assertNoDifference();
    }

    private static boolean portWithoutProcess(JsonNode graph) {
        for (JsonNode port : graph.get("ports")) {
            if (!port.hasNonNull("processId")) return true;
        }
        return false;
    }

    @Test
    void evaluatesConditionsAsTheKernelDoes() {
        KernelRandomCases cases = new KernelRandomCases("conditions");
        for (JsonNode entry : cases.read()) {
            cases.same("condition", outcome(entry), entry.get("answer"), entry);
        }
        cases.assertNoDifference();
    }

    private static ObjectNode outcome(JsonNode entry) {
        ObjectNode outcome = KernelRandomCases.MAPPER.createObjectNode();
        ConditionExpression condition;
        try {
            condition = ConditionExpression.compile(entry.get("source").asText());
        } catch (BusinessException refused) {
            return outcome.put("error", refused.getMessage());
        }
        ArrayNode attributes = outcome.putArray("attributes");
        new TreeSet<>(condition.attributeReferences()).forEach(attributes::add);
        try {
            condition.requireDeclaredAttributes(Set.of("a"));
            outcome.putNull("undeclared");
        } catch (BusinessException refused) {
            outcome.put("undeclared", refused.getMessage());
        }
        ArrayNode results = outcome.putArray("results");
        for (JsonNode snapshot : entry.get("snapshots")) results.add(condition.evaluate(values(snapshot)));
        return outcome;
    }

    /** A snapshot's fields as {@code FlowRunGraph} hands them to a condition. */
    private static Map<String, Object> values(JsonNode snapshot) {
        Map<String, Object> values = new HashMap<>();
        for (String field : new String[] {"quantity", "unit", "item"}) {
            if (snapshot.has(field)) values.put(field, value(snapshot.get(field)));
        }
        if (snapshot.path("attrs").isObject()) {
            Map<String, Object> attributes = new HashMap<>();
            snapshot.get("attrs").fields().forEachRemaining(field -> attributes.put(field.getKey(), value(field.getValue())));
            values.put("attrs", attributes);
        }
        return values;
    }

    private static Object value(JsonNode node) {
        if (node.isNumber()) return node.decimalValue();
        if (node.isTextual()) return node.textValue();
        return node.isBoolean() ? node.booleanValue() : null;
    }
}
