package org.myweb.flowmat.domain.workflow.application.executor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.math.BigDecimal;
import java.math.MathContext;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorDescriptor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorOutcome;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorSetting;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorSetting.Choice;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorRequest;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Component;

/**
 * The second built-in executor, {@code signal.transform}: pure arithmetic on one sampled signal, for the signal processing
 * pack (packs/signal-processing). The input's {@code attrs} carry {@code samples} (a list of numbers) and
 * {@code sampleRateHz}; the output carries the same two after the operation, and {@code count}. It was added through the
 * executor SPI (ADR-082) alone: the flow engine, the run and the pack format were not changed.
 *
 * <p>Arithmetic is decimal (64-bit decimal context), so the same input gives the same digits on every server.
 *
 * <pre>
 * {"operation": "validate"}
 * {"operation": "moving-average", "window": 5}
 * {"operation": "decimate", "factor": 2}
 * {"operation": "threshold-crossings", "threshold": 0.5, "direction": "rising"}
 * </pre>
 */
@Component
class SignalTransformExecutor implements NodeExecutor {
    static final String ID = "signal.transform";
    static final String VERSION = "1.0.0";
    static final int MAX_SAMPLES = 10_000;
    private static final int MAX_WINDOW = 1_000;
    private static final MathContext DECIMAL = MathContext.DECIMAL64;
    private static final Map<String, Set<String>> OPERATIONS = Map.of(
        "validate", Set.of(),
        "moving-average", Set.of("window"),
        "decimate", Set.of("factor"),
        "threshold-crossings", Set.of("threshold", "direction"));
    private static final Set<String> DIRECTIONS = Set.of("rising", "falling", "both");
    private static final ExecutorDescriptor DESCRIPTOR = new ExecutorDescriptor(ID, VERSION,
        ExecutorDescriptor.Kind.BUILTIN, ExecutorDescriptor.SideEffects.NONE, 10, "Signal transform");

    private final ObjectMapper mapper;

    SignalTransformExecutor(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public ExecutorDescriptor descriptor() {
        return DESCRIPTOR;
    }

    @Override
    public List<ExecutorSetting> settings() {
        return List.of(
            ExecutorSetting.choice("operation", "Operation", true,
                new Choice("validate", "Check only"), new Choice("moving-average", "Moving average"),
                new Choice("decimate", "Decimate"), new Choice("threshold-crossings", "Threshold crossings")),
            ExecutorSetting.integer("window", "Window (samples)", 2, MAX_WINDOW).when("operation", "moving-average"),
            ExecutorSetting.integer("factor", "Keep every Nth sample", 2, MAX_WINDOW).when("operation", "decimate"),
            ExecutorSetting.number("threshold", "Threshold").when("operation", "threshold-crossings"),
            ExecutorSetting.choice("direction", "Direction", false, new Choice("rising", "Rising"),
                new Choice("falling", "Falling"), new Choice("both", "Both")).when("operation", "threshold-crossings"));
    }

    @Override
    public void validateConfig(JsonNode config) {
        if (config == null || !config.isObject()) throw bad("config must be an object.");
        JsonNode operation = config.get("operation");
        if (operation == null || !operation.isTextual() || !OPERATIONS.containsKey(operation.textValue())) {
            throw bad("config.operation must be validate, moving-average, decimate or threshold-crossings.");
        }
        Set<String> allowed = OPERATIONS.get(operation.textValue());
        config.fieldNames().forEachRemaining(name -> {
            if (!"operation".equals(name) && !allowed.contains(name)) {
                throw bad("config." + name + " is not a setting of " + operation.textValue() + ".");
            }
        });
        switch (operation.textValue()) {
            case "moving-average" -> wholeNumber(config, "window", 2, MAX_WINDOW);
            case "decimate" -> wholeNumber(config, "factor", 2, MAX_WINDOW);
            case "threshold-crossings" -> {
                if (!config.path("threshold").isNumber()) throw bad("config.threshold must be a number.");
                if (config.has("direction") && !(config.get("direction").isTextual()
                    && DIRECTIONS.contains(config.get("direction").textValue()))) {
                    throw bad("config.direction must be rising, falling or both.");
                }
            }
            default -> { }
        }
    }

    @Override
    public ExecutorOutcome execute(ExecutorRequest request) {
        JsonNode config = request.config();
        JsonNode attrs = request.input() == null ? mapper.createObjectNode() : request.input().path("attrs");
        if (!attrs.isObject()) return invalid("Input attrs must be an object.");
        JsonNode rate = attrs.get("sampleRateHz");
        if (rate == null || !rate.isNumber() || rate.decimalValue().signum() <= 0) {
            return invalid("Input attrs.sampleRateHz must be a number above 0.");
        }
        JsonNode raw = attrs.get("samples");
        if (raw == null || !raw.isArray() || raw.isEmpty() || raw.size() > MAX_SAMPLES) {
            return invalid("Input attrs.samples must list 1 to " + MAX_SAMPLES + " numbers.");
        }
        List<BigDecimal> samples = new ArrayList<>(raw.size());
        for (JsonNode sample : raw) {
            if (!sample.isNumber()) return invalid("Input attrs.samples must list 1 to " + MAX_SAMPLES + " numbers.");
            samples.add(sample.decimalValue());
        }
        BigDecimal sampleRate = rate.decimalValue();
        ObjectNode out = mapper.createObjectNode();
        switch (config.path("operation").asText()) {
            case "moving-average" -> {
                int window = config.get("window").intValue();
                if (samples.size() < window) {
                    return invalid("The signal has " + samples.size() + " samples, fewer than the window of " + window + ".");
                }
                signal(out, movingAverage(samples, window), sampleRate);
            }
            case "decimate" -> {
                int factor = config.get("factor").intValue();
                List<BigDecimal> kept = new ArrayList<>();
                for (int index = 0; index < samples.size(); index += factor) kept.add(samples.get(index));
                signal(out, kept, sampleRate.divide(BigDecimal.valueOf(factor), DECIMAL));
            }
            case "threshold-crossings" -> crossings(out, samples, sampleRate, config.get("threshold").decimalValue(),
                config.path("direction").asText("rising"));
            default -> signal(out, samples, sampleRate);
        }
        ObjectNode output = mapper.createObjectNode();
        output.set("attrs", out);
        return new ExecutorOutcome.Succeeded(output);
    }

    /** Each output sample is the mean of {@code window} input samples ending at it; the first {@code window - 1} have none. */
    static List<BigDecimal> movingAverage(List<BigDecimal> samples, int window) {
        List<BigDecimal> result = new ArrayList<>(samples.size() - window + 1);
        BigDecimal sum = BigDecimal.ZERO;
        BigDecimal size = BigDecimal.valueOf(window);
        for (int index = 0; index < samples.size(); index++) {
            sum = sum.add(samples.get(index));
            if (index >= window) sum = sum.subtract(samples.get(index - window));
            if (index >= window - 1) result.add(sum.divide(size, DECIMAL));
        }
        return result;
    }

    /**
     * A rising crossing at index i is {@code samples[i-1] < threshold <= samples[i]}; a falling one is
     * {@code samples[i-1] >= threshold > samples[i]}. {@code atSeconds} is i divided by the sample rate.
     */
    private void crossings(ObjectNode out, List<BigDecimal> samples, BigDecimal sampleRate, BigDecimal threshold,
        String direction) {
        ArrayNode indices = mapper.createArrayNode();
        ArrayNode times = mapper.createArrayNode();
        for (int index = 1; index < samples.size(); index++) {
            boolean before = samples.get(index - 1).compareTo(threshold) >= 0;
            boolean now = samples.get(index).compareTo(threshold) >= 0;
            boolean rising = !before && now;
            boolean falling = before && !now;
            if ((rising && !"falling".equals(direction)) || (falling && !"rising".equals(direction))) {
                indices.add(index);
                times.add(plain(BigDecimal.valueOf(index).divide(sampleRate, DECIMAL)));
            }
        }
        out.put("crossings", indices.size());
        out.set("indices", indices);
        out.set("atSeconds", times);
        out.put("count", samples.size());
        out.put("sampleRateHz", plain(sampleRate));
    }

    private void signal(ObjectNode out, List<BigDecimal> samples, BigDecimal sampleRate) {
        ArrayNode values = out.putArray("samples");
        for (BigDecimal sample : samples) values.add(plain(sample));
        out.put("sampleRateHz", plain(sampleRate));
        out.put("count", samples.size());
    }

    /** Without trailing zeros and never in exponent form, so 2.50 and 2.5 are written alike. */
    private static BigDecimal plain(BigDecimal value) {
        BigDecimal stripped = value.stripTrailingZeros();
        return stripped.scale() < 0 ? stripped.setScale(0) : stripped;
    }

    private static ExecutorOutcome invalid(String message) {
        return new ExecutorOutcome.Failed("INPUT_INVALID", message, false);
    }

    private static void wholeNumber(JsonNode config, String field, int min, int max) {
        JsonNode value = config.get(field);
        if (value == null || !value.isInt() || value.intValue() < min || value.intValue() > max) {
            throw bad("config." + field + " must be a whole number from " + min + " to " + max + ".");
        }
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
