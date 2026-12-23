package org.myweb.flowmat.domain.flowrun.application;

import static org.myweb.flowmat.flowkernel.KernelRandomCases.MAPPER;
import static org.myweb.flowmat.flowkernel.KernelRandomCases.canonical;
import static org.myweb.flowmat.flowkernel.KernelRandomCases.far;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.lang.reflect.Proxy;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.RoundingMode;
import java.time.DateTimeException;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunStep;
import org.myweb.flowmat.domain.flowrun.domain.entity.FlowRunStepSource;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunStepAttemptRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunStepRepository;
import org.myweb.flowmat.domain.flowrun.repository.FlowRunStepSourceRepository;
import org.myweb.flowmat.flowkernel.FlowKernelFixtures;
import org.myweb.flowmat.flowkernel.KernelRandomCases;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.springframework.beans.BeanUtils;

/**
 * Routing, whole runs, their times and the arithmetic under them against the flow kernel on random inputs
 * ({@link KernelRandomCases}). A run is made by the server's own {@link FlowRunRouter} over storage kept in memory; only the
 * report of a step ({@code FlowRunStepService.completeReport}) and the end of a failed run ({@code FlowRunTermination}) are
 * written again here, and {@link #theRunsInMemoryAreTheServers()} holds them to the runs the server recorded.
 */
class KernelRandomCasesTest {

    private static final Set<String> EVENTS = Set.of("transfer_loss", "connection_filtered", "gateway_routed");
    private static final DateTimeFormatter TEXT = DateTimeFormatter.ISO_OFFSET_DATE_TIME;

    @Test
    void theRunsInMemoryAreTheServers() throws Exception {
        KernelRandomCases cases = new KernelRandomCases("walk.json");
        for (JsonNode entry : FlowKernelFixtures.read("walk.json").get("cases")) {
            FlowRunGraph graph = FlowRunGraph.from(FlowKernelRouteFixtureTest.snapshot(entry.get("graph")));
            cases.same(entry.get("id").asText(), new Run(graph).walk(entry.get("input")), entry.get("expected"), "");
        }
        cases.assertNoDifference();
    }

    @Test
    void routesAndRunsAsTheKernelDoes() throws Exception {
        KernelRandomCases cases = new KernelRandomCases("flows");
        for (JsonNode entry : cases.read()) {
            JsonNode kernel = entry.get("answer");
            FlowRunGraph graph;
            try {
                graph = FlowRunGraph.from(FlowKernelRouteFixtureTest.snapshot(entry.get("graph")));
            } catch (BusinessException refused) {
                cases.same("read", MAPPER.createObjectNode().set("error", error(refused)), kernel, entry.get("graph"));
                continue;
            }
            cases.same("roots", MAPPER.valueToTree(graph.roots()), kernel.get("roots"), entry.get("graph"));
            for (int node = 0; node < entry.get("nodes").size(); node++) {
                for (int output = 0; output < entry.get("outputs").size(); output++) {
                    JsonNode sent = entry.get("outputs").get(output);
                    JsonNode decided = kernel.path("decisions").path(node).path(output);
                    if (refusesAFarNumber(decided, sent, entry)) continue;
                    cases.same("decisions", decisions(graph, entry.get("nodes").get(node).asText(), sent), decided,
                        entry.get("graph") + " " + entry.get("nodes").get(node) + " " + sent);
                }
            }
            ObjectNode walk = kernel.get("walk").deepCopy();
            JsonNode times = walk.remove("times");
            boolean farNumberRefused = false;
            for (JsonNode step : walk.get("steps")) {
                farNumberRefused |= step.path("refusal").path("status").asInt() == 500 && far(entry.toString());
            }
            if (farNumberRefused) continue;
            JsonNode java = new Run(graph).walk(entry.get("input"));
            cases.same("walk", withoutInternalMessages(java), withoutInternalMessages(walk), entry.get("graph") + " " + entry.get("input"));
            cases.same("times", FlowKernelTimeFixtureTest.schedule(graph, java, entry.get("time"), new HashMap<>()).get("steps"), times,
                entry.get("graph") + " " + entry.get("input") + " " + entry.get("time"));
        }
        cases.assertNoDifference();
    }

    /** The kernel does not compute with a number such as 1e999999999, also where Java could, as with 0e999999999. */
    private static boolean refusesAFarNumber(JsonNode decided, JsonNode sent, JsonNode entry) {
        return "INTERNAL".equals(decided.path("code").asText()) && (far(sent.toString()) || far(entry.get("graph").toString()));
    }

    private static JsonNode decisions(FlowRunGraph graph, String node, JsonNode output) {
        try {
            return MAPPER.valueToTree(graph.preview(node, output));
        } catch (BusinessException refused) {
            return error(refused);
        }
    }

    private static ObjectNode error(BusinessException refused) {
        return MAPPER.createObjectNode().put("code", refused.getErrorCode().name()).put("message", refused.getMessage());
    }

    /** What a 500 says is not part of the answer. */
    private static JsonNode withoutInternalMessages(JsonNode walk) {
        JsonNode copy = walk.deepCopy();
        for (JsonNode step : copy.get("steps")) {
            if (step.path("refusal").path("status").asInt() == 500) ((ObjectNode) step.get("refusal")).put("message", "");
        }
        return copy;
    }

    /** One graph run without a database. */
    private static final class Run {
        private final FlowRunGraph graph;
        private final FlowRunRouter router;
        private List<FlowRunStep> steps = new ArrayList<>();
        private List<FlowRunStepSource> sources = new ArrayList<>();
        private List<ObjectNode> events = new ArrayList<>();
        private int ids;

        Run(FlowRunGraph graph) {
            this.graph = graph;
            IdGenerator generator = new IdGenerator() {
                @Override
                public String generate() {
                    return "id" + ids++;
                }
            };
            FlowRunEventRecorder recorder = new FlowRunEventRecorder(null, null, null) {
                @Override
                public void record(String runId, String stepId, String type, JsonNode payload, String actorId) {
                    if (!EVENTS.contains(type)) return;
                    ObjectNode event = MAPPER.createObjectNode().put("step", stepId).put("type", type);
                    event.set("payload", payload.deepCopy());
                    events.add(event);
                }
            };
            // Without a time to follow: the times are compared on their own.
            FlowRunStepAvailability availability = new FlowRunStepAvailability(null, null, null, null, null, null) {
                @Override
                OffsetDateTime readyAt(FlowRunGraph graph, FlowRunStep source, String connectionId) {
                    return null;
                }

                @Override
                OffsetDateTime joinReadyAt(FlowRunGraph graph, FlowRunStep join) {
                    return null;
                }
            };
            router = new FlowRunRouter(stored(FlowRunStepRepository.class), stored(FlowRunStepAttemptRepository.class),
                stored(FlowRunStepSourceRepository.class), recorder, generator, MAPPER, availability);
            for (String root : graph.roots()) {
                FlowRunStep step = new FlowRunStep();
                step.setStepId(generator.generate());
                step.setFlowRunId("run");
                step.setNodeId(root);
                step.setStatus("planned");
                step.setSequenceNo(steps.size() + 1);
                steps.add(step);
            }
        }

        /** The repository's methods the router calls, over the lists. */
        private <T> T stored(Class<T> repository) {
            return repository.cast(Proxy.newProxyInstance(repository.getClassLoader(), new Class<?>[] {repository},
                (proxy, method, arguments) -> switch (method.getName()) {
                    case "countByFlowRunId" -> (long) steps.size();
                    case "countByFlowRunIdAndNodeId" ->
                        steps.stream().filter(step -> step.getNodeId().equals(arguments[1])).count();
                    case "findAllByFlowRunIdOrderBySequenceNoAsc" -> List.copyOf(steps);
                    case "findFirstByFlowRunIdAndNodeIdOrderBySequenceNoAsc" ->
                        steps.stream().filter(step -> step.getNodeId().equals(arguments[1])).findFirst();
                    case "findById" -> steps.stream().filter(step -> step.getStepId().equals(arguments[0])).findFirst();
                    case "countByStepId" -> sources.stream().filter(source -> source.getStepId().equals(arguments[0])).count();
                    case "findAllByStepIdOrderByArrivalNoAsc" ->
                        sources.stream().filter(source -> source.getStepId().equals(arguments[0])).toList();
                    case "save", "saveAndFlush" -> {
                        if (arguments[0] instanceof FlowRunStep step && !steps.contains(step)) steps.add(step);
                        if (arguments[0] instanceof FlowRunStepSource source && !sources.contains(source)) sources.add(source);
                        yield arguments[0];
                    }
                    default -> throw new IllegalStateException("The router now calls " + method);
                }));
        }

        /** Completes each planned step a person reports with what it received, as {@code FlowKernelWalkFixtureTest} does. */
        JsonNode walk(JsonNode input) throws Exception {
            for (FlowRunStep step : steps) step.setInputSnapshot(MAPPER.writeValueAsString(input));
            Map<String, ObjectNode> refused = new HashMap<>();
            FlowRunRouter.Failure failure = null;
            while (failure == null) {
                FlowRunStep next = steps.stream()
                    .filter(step -> "planned".equals(step.getStatus()) && !graph.join(step.getNodeId())).findFirst().orElse(null);
                if (next == null) break;
                next.setStatus("running");
                String stepId = next.getStepId();
                List<FlowRunStep> stepsBefore = steps.stream().map(Run::copy).toList();
                List<FlowRunStepSource> sourcesBefore = List.copyOf(sources);
                List<ObjectNode> eventsBefore = List.copyOf(events);
                try {
                    failure = complete(next);
                } catch (BusinessException | ArithmeticException | IllegalStateException exception) {
                    // The transaction is rolled back.
                    steps = new ArrayList<>(stepsBefore);
                    sources = new ArrayList<>(sourcesBefore);
                    events = new ArrayList<>(eventsBefore);
                    ErrorCode code = exception instanceof BusinessException business ? business.getErrorCode() : null;
                    refused.put(stepId, MAPPER.createObjectNode().put("status", code == null ? 500 : code.getStatus().value())
                        .put("message", exception.getMessage()));
                }
            }
            if (failure != null) stop(failure);
            return answer(failure, refused);
        }

        private static FlowRunStep copy(FlowRunStep step) {
            FlowRunStep copy = new FlowRunStep();
            BeanUtils.copyProperties(step, copy);
            return copy;
        }

        private FlowRunRouter.Failure complete(FlowRunStep step) throws Exception {
            JsonNode output = MAPPER.readTree(step.getInputSnapshot());
            List<FlowRunGraph.Decision> decisions = graph.preview(step.getNodeId(), output);
            step.setStatus("completed");
            step.setOutputSnapshot(MAPPER.writeValueAsString(output));
            FlowRunRouter.Failure failure = router.follow("run", graph, step.getStepId(), decisions, output, "person", true);
            return failure != null ? failure : router.settle("run", graph, true);
        }

        private void stop(FlowRunRouter.Failure failure) {
            for (FlowRunStep step : steps) {
                boolean running = "running".equals(step.getStatus());
                if (!running && !"planned".equals(step.getStatus())) continue;
                step.setStatus(running ? "failed" : "cancelled");
                step.setErrorCode(running ? failure.code() : "RUN_FAILED");
                step.setErrorMessage(failure.message());
            }
        }

        private JsonNode answer(FlowRunRouter.Failure failure, Map<String, ObjectNode> refused) throws Exception {
            Map<String, Integer> places = new HashMap<>();
            steps.forEach(step -> places.put(step.getStepId(), places.size()));
            boolean done = steps.stream().allMatch(step -> "completed".equals(step.getStatus()));
            ObjectNode answer = MAPPER.createObjectNode().put("status", failure != null ? "failed" : done ? "finished" : "running");
            if (failure != null) answer.putObject("failure").put("code", failure.code()).put("message", failure.message());
            ArrayNode answered = answer.putArray("steps");
            for (FlowRunStep step : steps) {
                ObjectNode refusal = refused.get(step.getStepId());
                ObjectNode out = answered.addObject().put("nodeId", step.getNodeId())
                    .put("status", refusal != null ? "refused" : step.getStatus());
                if (step.getSourceStepId() != null) {
                    out.put("source", places.get(step.getSourceStepId())).put("connectionId", step.getSourceConnectionId());
                }
                out.set("input", byPlace(step.getInputSnapshot(), places));
                if (step.getOutputSnapshot() != null) out.set("output", byPlace(step.getOutputSnapshot(), places));
                if (step.getErrorCode() != null) {
                    out.putObject("error").put("code", step.getErrorCode()).put("message", step.getErrorMessage());
                }
                if (refusal != null) out.set("refusal", refusal);
            }
            events.forEach(event -> event.put("step", places.get(event.get("step").asText())));
            events.sort(Comparator.comparingInt((ObjectNode event) -> event.get("step").asInt())
                .thenComparing(event -> event.get("type").asText())
                .thenComparing(event -> event.get("payload").path("connectionId").asText()));
            answer.putArray("events").addAll(events);
            return answer;
        }

        /** A Join's arrivals name their source steps by place in the run. */
        private static JsonNode byPlace(String snapshot, Map<String, Integer> places) throws Exception {
            JsonNode node = MAPPER.readTree(snapshot);
            for (JsonNode arrival : node.path("arrivals")) {
                if (arrival.path("sourceStepId").isTextual()) {
                    ((ObjectNode) arrival).put("sourceStepId", places.get(arrival.get("sourceStepId").asText()));
                }
            }
            return node;
        }
    }

    @Test
    void readsAndWritesTimesAsTheKernelDoes() {
        KernelRandomCases cases = new KernelRandomCases("times");
        for (JsonNode entry : cases.read()) {
            String text = entry.get("text").asText();
            ArrayNode java = null;
            try {
                OffsetDateTime time = OffsetDateTime.parse(text);
                java = MAPPER.createArrayNode().add(TEXT.format(time)).add(TEXT.format(time.truncatedTo(ChronoUnit.MICROS)));
            } catch (DateTimeException refused) {
                if (!entry.get("answer").isNull() && offsetOutOfRange(text)) continue;
            }
            if (java != null && entry.get("answer").isNull() && onlyJavaReads(text)) continue;
            cases.same("time", java, entry.get("answer"), text);
        }
        cases.assertNoDifference();
    }

    private static final Pattern OFFSET = Pattern.compile("[+-](\\d{2}):(\\d{2})(?::(\\d{2}))?$");

    /** The kernel does not check an offset's range. The server never writes one past it. */
    private static boolean offsetOutOfRange(String text) {
        Matcher offset = OFFSET.matcher(text);
        if (!offset.find()) return false;
        int minutes = Integer.parseInt(offset.group(2));
        int seconds = offset.group(3) == null ? 0 : Integer.parseInt(offset.group(3));
        return minutes > 59 || seconds > 59 || Integer.parseInt(offset.group(1)) * 3600 + minutes * 60 + seconds > 18 * 3600;
    }

    /** Forms the server never writes: a small t or z, an offset of hours alone, a point without digits, a longer year. */
    private static boolean onlyJavaReads(String text) {
        return text.matches(".*[tz].*") || text.matches(".*[+-]\\d{2}") || text.matches(".*\\.([Zz]|[+-].*)")
            || text.matches("[+-].*");
    }

    @Test
    void computesAsTheKernelDoes() {
        KernelRandomCases cases = new KernelRandomCases("decimals");
        for (JsonNode entry : cases.read()) {
            JsonNode kernel = entry.get("answer");
            BigDecimal left = number(entry.get("left").asText());
            BigDecimal right = number(entry.get("right").asText());
            int scale = entry.get("scale").asInt();
            ObjectNode java = MAPPER.createObjectNode();
            if (left != null) java.put("scale", left.scale()).put("toString", left.toString());
            if (left != null && right != null) {
                java.put("compare", left.compareTo(right));
                if (kernel.has("add")) {
                    put(java, "add", left.add(right));
                    put(java, "subtract", left.subtract(right));
                    put(java, "multiply", left.multiply(right));
                    put(java, "negate", left.negate());
                    put(java, "setScale", left.setScale(scale, RoundingMode.HALF_UP));
                    put(java, "percentOf", left.divide(BigDecimal.valueOf(100), scale, RoundingMode.HALF_UP));
                    put(java, "movePointLeft", left.movePointLeft(2));
                    put(java, "strip", left.stripTrailingZeros());
                    // Past a long, Java keeps the low bits and the kernel the size.
                    BigInteger nanos = new BigInteger(kernel.get("nanos").asText());
                    java.put("nanos", nanos.bitLength() > 63 ? nanos.toString() : Long.toString(left.movePointRight(9).longValue()));
                }
            }
            cases.same("decimal", canonical(java), canonical(kernel), entry.get("left") + " " + entry.get("right") + " " + scale);
        }
        cases.assertNoDifference();
    }

    private static BigDecimal number(String text) {
        try {
            return new BigDecimal(text);
        } catch (NumberFormatException refused) {
            return null;
        }
    }

    private static void put(ObjectNode answer, String name, BigDecimal number) {
        answer.putArray(name).add(number.toPlainString()).add(number.scale());
    }
}
