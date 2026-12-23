package org.myweb.flowmat.domain.workflow.application.executor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import org.myweb.flowmat.domain.connector.application.publicapi.ConnectorMappingQuery;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorDescriptor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorOutcome;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorSetting;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorRequest;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.domain.workflow.domain.contract.PortSchema;
import org.myweb.flowmat.domain.workflow.domain.expression.ConditionExpression;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Component;

/**
 * The first built-in executor, {@code data.transform} (docs/architecture/adr/ADR-082-node-executor-spi.md decision 5):
 * checks the input's {@code attrs} against a schema, builds the output's {@code attrs} with a bounded JSON mapping, and
 * checks the output with condition rules. Where the output goes next is the graph's business (Exclusive gateways and
 * connection conditions), so the same output can branch without this executor knowing the branches.
 *
 * <pre>{"inputSchema": {...}, "output": {mapping}, "checks": [{"rule": "attrs.rows > 0", "message": "No rows."}]}</pre>
 */
@Component
class DataTransformExecutor implements NodeExecutor {
    static final String ID = "data.transform";
    static final String VERSION = "1.0.0";
    private static final int MAX_CHECKS = 20;
    private static final int MAX_MESSAGE = 300;
    private static final Set<String> FIELDS = Set.of("inputSchema", "output", "checks");
    private static final ExecutorDescriptor DESCRIPTOR = new ExecutorDescriptor(ID, VERSION,
        ExecutorDescriptor.Kind.BUILTIN, ExecutorDescriptor.SideEffects.NONE, 10, "Data transform");

    private final ConnectorMappingQuery mappings;
    private final ObjectMapper mapper;

    DataTransformExecutor(ConnectorMappingQuery mappings, ObjectMapper mapper) {
        this.mappings = mappings;
        this.mapper = mapper;
    }

    @Override
    public ExecutorDescriptor descriptor() {
        return DESCRIPTOR;
    }

    @Override
    public java.util.List<ExecutorSetting> settings() {
        return java.util.List.of(
            ExecutorSetting.json("inputSchema", "Input schema", false),
            ExecutorSetting.json("output", "Output mapping", true),
            ExecutorSetting.json("checks", "Checks", false));
    }

    @Override
    public void validateConfig(JsonNode config) {
        if (config == null || !config.isObject()) throw bad("config must be an object.");
        config.fieldNames().forEachRemaining(name -> {
            if (!FIELDS.contains(name)) throw bad("config." + name + " is not a data.transform setting.");
        });
        if (config.has("inputSchema")) PortSchema.parse(config.get("inputSchema"));
        if (!config.has("output")) throw bad("config.output is required: the mapping that builds the output attrs.");
        try {
            mappings.validate(config.get("output"));
        } catch (BusinessException invalid) {
            throw bad("config.output is not a valid mapping (from, literal or object).");
        }
        if (!config.get("output").has("object")) {
            throw bad("config.output must build an object: {\"object\": {...}}.");
        }
        checks(config);
    }

    @Override
    public ExecutorOutcome execute(ExecutorRequest request) {
        JsonNode config = request.config();
        JsonNode input = request.input() == null ? mapper.createObjectNode() : request.input();
        PortSchema schema = PortSchema.parse(config.get("inputSchema"));
        if (schema != null) {
            String problem = schemaProblem(schema, input.path("attrs"));
            if (problem != null) return new ExecutorOutcome.Failed("INPUT_INVALID", problem, false);
        }
        JsonNode attrs;
        try {
            attrs = mappings.map(input, config.get("output"));
        } catch (BusinessException failed) {
            return new ExecutorOutcome.Failed("MAPPING_FAILED",
                "The output mapping found no value at a required source, or its result was too large.", false);
        }
        ObjectNode output = mapper.createObjectNode();
        output.set("attrs", attrs);
        Map<String, Object> values = Map.of("attrs", scalars(attrs));
        for (Check check : checks(config)) {
            if (!check.rule().evaluate(values)) {
                return new ExecutorOutcome.Failed("CHECK_FAILED", check.message(), false);
            }
        }
        return new ExecutorOutcome.Succeeded(output);
    }

    private record Check(ConditionExpression rule, String message) { }

    private static java.util.List<Check> checks(JsonNode config) {
        JsonNode checks = config.get("checks");
        if (checks == null) return java.util.List.of();
        if (!checks.isArray() || checks.size() > MAX_CHECKS) {
            throw bad("config.checks must be a list of at most " + MAX_CHECKS + " checks.");
        }
        java.util.List<Check> result = new java.util.ArrayList<>();
        for (JsonNode check : checks) {
            if (!check.isObject() || check.size() != 2 || !check.path("rule").isTextual()
                || !check.path("message").isTextual()) {
                throw bad("Each check has exactly a rule and a message.");
            }
            String message = check.path("message").textValue().strip();
            if (message.isEmpty() || message.length() > MAX_MESSAGE) {
                throw bad("A check's message is 1 to " + MAX_MESSAGE + " characters.");
            }
            result.add(new Check(ConditionExpression.compile(check.path("rule").textValue()), message));
        }
        return result;
    }

    /** As a port's schema check (FlowRunPortContracts), but for the input, and named in the failure. */
    private static String schemaProblem(PortSchema schema, JsonNode attrs) {
        if (!attrs.isMissingNode() && !attrs.isObject()) return "Input attrs must be an object.";
        for (String name : schema.required()) {
            if (!attrs.hasNonNull(name)) return "Input attrs." + name + " is required.";
        }
        for (Map.Entry<String, String> property : schema.properties().entrySet()) {
            JsonNode value = attrs.get(property.getKey());
            if (value == null || value.isNull()) continue;
            if (!PortSchema.matches(property.getValue(), value)) return "Input attrs." + property.getKey() + " must be " + property.getValue() + ".";
        }
        return null;
    }

    private static Map<String, Object> scalars(JsonNode attrs) {
        Map<String, Object> values = new HashMap<>();
        attrs.fields().forEachRemaining(entry -> {
            JsonNode value = entry.getValue();
            if (value.isNumber()) values.put(entry.getKey(), value.decimalValue());
            else if (value.isTextual()) values.put(entry.getKey(), value.textValue());
            else if (value.isBoolean()) values.put(entry.getKey(), value.booleanValue());
        });
        return values;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
