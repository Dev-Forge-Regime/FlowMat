package org.myweb.flowmat.flowkernel;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.cfg.JsonNodeFeature;
import com.fasterxml.jackson.databind.json.JsonMapper;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.StringJoiner;
import java.util.TreeMap;
import java.util.regex.Pattern;

/**
 * Random inputs with the kernel's answers, for Java to answer too. flowmat-compute's {@code scripts/java-cases.sh OUT SEED
 * COUNT} writes them; {@code -Dkernel.cases=OUT} reads those instead of the small set kept in the test resources.
 *
 * <p>The answers are the kernel's, not Java's: when the meaning changes on purpose, write the small set again with the
 * version in {@code compute/COMPUTE_VERSION}.
 */
public final class KernelRandomCases {

    /** Numbers exactly as written, and written as the server writes them. */
    public static final ObjectMapper MAPPER = JsonMapper.builder()
        .enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
        .disable(JsonNodeFeature.STRIP_TRAILING_BIGDECIMAL_ZEROES)
        .build();

    /** An exponent such as 1e999999999's, where the kernel refuses to compute (flowmat-compute's flow-kernel/README.md). */
    private static final Pattern FAR = Pattern.compile("[0-9][eE][+-]?[0-9]{5,}");

    private final String name;
    private final List<String> differences = new ArrayList<>();
    private int compared;

    public KernelRandomCases(String name) {
        this.name = name;
    }

    /** The cases of one file; one whose numbers Java cannot read is left out. */
    public List<JsonNode> read() {
        String directory = System.getProperty("kernel.cases");
        try {
            List<String> lines = directory == null
                ? new String(getClass().getResourceAsStream("/kernel-random-cases/" + name + ".jsonl").readAllBytes(),
                    StandardCharsets.UTF_8).lines().toList()
                : Files.readAllLines(Path.of(directory, name + ".jsonl"));
            List<JsonNode> cases = new ArrayList<>();
            for (String line : lines) {
                try {
                    cases.add(MAPPER.readTree(line));
                } catch (JsonProcessingException | NumberFormatException unreadable) {
                    assertThat(far(line)).as(line).isTrue();
                }
            }
            assertThat(cases).isNotEmpty();
            return cases;
        } catch (IOException exception) {
            throw new UncheckedIOException(exception);
        }
    }

    public static boolean far(String text) {
        return FAR.matcher(text).find();
    }

    public void same(String what, JsonNode java, JsonNode kernel, Object input) {
        same(what, canonical(java), canonical(kernel), input);
    }

    public void same(String what, String java, String kernel, Object input) {
        compared++;
        if (!java.equals(kernel)) {
            differences.add(what + "\n  input  " + input + "\n  java   " + java + "\n  kernel " + kernel);
        }
    }

    public void assertNoDifference() {
        System.out.printf("%s: %d answers compared, %d differ%n", name, compared, differences.size());
        assertThat(differences.stream().limit(20).toList()).as("%d of %d answers differ", differences.size(), compared).isEmpty();
    }

    /** JSON with keys in order and each number plain with its scale, so {@code 1E+2} is {@code 100} and 2.50 is not 2.5. */
    public static String canonical(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) return "null";
        if (node.isNumber()) {
            BigDecimal number = node.decimalValue();
            return Math.abs((long) number.scale()) < 10_000 ? number.toPlainString() : number.toString();
        }
        if (node.isArray()) {
            StringJoiner items = new StringJoiner(",", "[", "]");
            node.forEach(item -> items.add(canonical(item)));
            return items.toString();
        }
        if (node.isObject()) {
            TreeMap<String, String> fields = new TreeMap<>();
            node.fields().forEachRemaining(field -> fields.put(field.getKey(), canonical(field.getValue())));
            StringJoiner items = new StringJoiner(",", "{", "}");
            fields.forEach((key, value) -> items.add(MAPPER.getNodeFactory().textNode(key) + ":" + value));
            return items.toString();
        }
        return node.toString();
    }
}
