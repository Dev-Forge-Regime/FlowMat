package org.myweb.flowmat.domain.workflow.application.pack;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutors;
import org.myweb.flowmat.domain.workflow.domain.contract.PortSchema;
import org.myweb.flowmat.global.exception.BusinessException;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

/**
 * The domain packs this server carries: every {@code packs/<id>/manifest.yaml} and {@code packs/<id>/<version>/manifest.yaml}
 * on the class path, checked when the server starts (docs/architecture/adr/ADR-083-domain-pack-format.md). A pack that
 * does not pass stops the server, so a published revision never names a node type that was not checked.
 *
 * <p>Several versions of one pack can be carried side by side: a draft node keeps the version it was made from, and a
 * new node takes the version asked for, or the pack's first version when none is named (ADR-085). Format 1 has no list type in port schemas; format 2 has it.
 */
@Component
public class DomainPackRegistry {
    static final Set<Integer> FORMAT_VERSIONS = Set.of(1, 2);
    private static final Pattern ID = Pattern.compile("[a-z][a-z0-9]*(-[a-z0-9]+)*");
    private static final Pattern VERSION = Pattern.compile("\\d{1,4}\\.\\d{1,4}\\.\\d{1,4}");
    private static final Set<String> PACK_FIELDS = Set.of("formatVersion", "id", "version", "title", "description", "nodeTypes");
    private static final Set<String> NODE_FIELDS = Set.of("id", "title", "description", "executor", "ports", "config", "policy");
    private static final Set<String> PORT_FIELDS = Set.of("name", "resourceType", "schema", "validationRule");
    private static final Set<String> POLICY_FIELDS = Set.of("timeoutSeconds", "retryLimit");

    /** By id, then by version from oldest to newest. */
    private final Map<String, TreeMap<String, DomainPack>> packs;

    public DomainPackRegistry(NodeExecutors executors, ObjectMapper mapper) throws IOException {
        Map<String, TreeMap<String, DomainPack>> loaded = new TreeMap<>();
        Resource[] manifests = new PathMatchingResourcePatternResolver().getResources("classpath*:packs/**/manifest.yaml");
        for (Resource manifest : manifests) {
            DomainPack pack;
            try (InputStream input = manifest.getInputStream()) {
                Object raw = new Yaml(new SafeConstructor(new LoaderOptions())).load(input);
                pack = read(mapper.valueToTree(raw), executors);
            } catch (RuntimeException invalid) {
                throw new IllegalStateException("Domain pack " + manifest.getDescription() + " is invalid: "
                    + invalid.getMessage(), invalid);
            }
            if (loaded.computeIfAbsent(pack.id(), id -> new TreeMap<>(DomainPackRegistry::compareVersions))
                .putIfAbsent(pack.version(), pack) != null) {
                throw new IllegalStateException("Two domain packs have the id " + pack.id() + " and version "
                    + pack.version() + ".");
            }
        }
        this.packs = Collections.unmodifiableMap(loaded);
    }

    /** Every pack and version, by id and then from oldest to newest version. */
    public List<DomainPack> list() {
        return packs.values().stream().flatMap(versions -> versions.values().stream()).toList();
    }

    /** The newest version of each pack, by id. */
    public List<DomainPack> latest() {
        return packs.values().stream().map(versions -> versions.lastEntry().getValue()).toList();
    }

    /** The versions of a pack carried here, oldest first. */
    public List<String> versions(String packId) {
        TreeMap<String, DomainPack> versions = packId == null ? null : packs.get(packId);
        return versions == null ? List.of() : List.copyOf(versions.keySet());
    }

    /**
     * The pack's first version carried here: what a caller that names no version gets, as before there were several
     * (ADR-085). The editor names the version it shows.
     */
    public Optional<DomainPack> find(String packId) {
        TreeMap<String, DomainPack> versions = packId == null ? null : packs.get(packId);
        return Optional.ofNullable(versions == null ? null : versions.firstEntry().getValue());
    }

    /** That exact version of the pack. */
    public Optional<DomainPack> find(String packId, String version) {
        TreeMap<String, DomainPack> versions = packId == null ? null : packs.get(packId);
        return Optional.ofNullable(versions == null || version == null ? null : versions.get(version));
    }

    /** major.minor.patch by number, so 0.10.0 is newer than 0.9.0. */
    static int compareVersions(String left, String right) {
        String[] a = left.split("\\.");
        String[] b = right.split("\\.");
        for (int index = 0; index < 3; index++) {
            int order = Integer.compare(Integer.parseInt(a[index]), Integer.parseInt(b[index]));
            if (order != 0) return order;
        }
        return 0;
    }

    static DomainPack read(JsonNode json, NodeExecutors executors) {
        object(json, "manifest", PACK_FIELDS);
        if (!json.path("formatVersion").isInt() || !FORMAT_VERSIONS.contains(json.path("formatVersion").intValue())) {
            throw invalid("formatVersion must be 1 or 2.");
        }
        int format = json.path("formatVersion").intValue();
        String id = id(json, "id");
        String version = text(json, "version", 30);
        if (!VERSION.matcher(version).matches()) throw invalid("version must be major.minor.patch.");
        String title = text(json, "title", 120);
        String description = optionalText(json, "description");
        JsonNode nodeTypes = json.get("nodeTypes");
        if (nodeTypes == null || !nodeTypes.isArray() || nodeTypes.isEmpty() || nodeTypes.size() > 100) {
            throw invalid("nodeTypes must list 1 to 100 node types.");
        }
        Map<String, DomainPack.NodeType> types = new LinkedHashMap<>();
        for (JsonNode node : nodeTypes) {
            DomainPack.NodeType type = nodeType(node, executors, format);
            if (types.putIfAbsent(type.id(), type) != null) throw invalid("Two node types have the id " + type.id() + ".");
        }
        return new DomainPack(id, version, format, title, description, List.copyOf(types.values()));
    }

    private static DomainPack.NodeType nodeType(JsonNode node, NodeExecutors executors, int format) {
        object(node, "nodeType", NODE_FIELDS);
        String id = id(node, "id");
        String where = "nodeType " + id;
        String title = text(node, "title", 100);
        String description = optionalText(node, "description");
        String executorId = null;
        String executorVersion = null;
        JsonNode config = null;
        if (node.has("executor")) {
            JsonNode executor = node.get("executor");
            object(executor, where + ".executor", Set.of("id", "version"));
            executorId = text(executor, "id", 100);
            executorVersion = text(executor, "version", 30);
            String wanted = executorId;
            String wantedVersion = executorVersion;
            NodeExecutor found = executors.find(executorId, executorVersion).orElseThrow(() -> invalid(where
                + " needs executor " + wanted + " " + wantedVersion + ", which this server does not carry."));
            config = node.has("config") ? node.get("config") : new ObjectMapper().createObjectNode();
            try {
                found.validateConfig(config);
            } catch (BusinessException rejected) {
                throw invalid(where + ".config: " + rejected.getMessage());
            }
        } else if (node.has("config")) {
            throw invalid(where + " has config but no executor.");
        }
        JsonNode ports = node.path("ports");
        if (!ports.isMissingNode()) object(ports, where + ".ports", Set.of("inputs", "outputs"));
        List<DomainPack.Port> inputs = ports(ports.get("inputs"), where + ".ports.inputs", format);
        List<DomainPack.Port> outputs = ports(ports.get("outputs"), where + ".ports.outputs", format);
        Integer timeout = null;
        Integer retryLimit = null;
        if (node.has("policy")) {
            JsonNode policy = node.get("policy");
            object(policy, where + ".policy", POLICY_FIELDS);
            timeout = integer(policy, "timeoutSeconds", 1, 604_800, where);
            retryLimit = integer(policy, "retryLimit", 0, 10, where);
        }
        return new DomainPack.NodeType(id, title, description, executorId, executorVersion, config, inputs, outputs,
            timeout, retryLimit);
    }

    private static List<DomainPack.Port> ports(JsonNode ports, String where, int format) {
        if (ports == null) return List.of();
        if (!ports.isArray() || ports.size() > 20) throw invalid(where + " must list at most 20 ports.");
        List<DomainPack.Port> result = new ArrayList<>();
        for (JsonNode port : ports) {
            object(port, where, PORT_FIELDS);
            String name = text(port, "name", 100);
            String resourceType = text(port, "resourceType", 50);
            JsonNode schema = port.get("schema");
            PortSchema parsed;
            try {
                parsed = PortSchema.parse(schema);
            } catch (BusinessException rejected) {
                throw invalid(where + " " + name + ": " + rejected.getMessage());
            }
            if (format == 1 && parsed != null && parsed.properties().values().stream().anyMatch(PortSchema::isList)) {
                throw invalid(where + " " + name + ": formatVersion 1 has no list type; use formatVersion 2.");
            }
            String rule = port.has("validationRule") ? text(port, "validationRule", 2000) : null;
            result.add(new DomainPack.Port(name, resourceType, schema, rule));
        }
        return List.copyOf(result);
    }

    private static void object(JsonNode node, String where, Set<String> fields) {
        if (node == null || !node.isObject()) throw invalid(where + " must be a mapping.");
        node.fieldNames().forEachRemaining(name -> {
            if (!fields.contains(name)) throw invalid(where + " has an unknown field " + name + ".");
        });
    }

    private static String id(JsonNode node, String field) {
        String value = text(node, field, 100);
        if (!ID.matcher(value).matches()) throw invalid(field + " must be lower-case words joined by '-': " + value);
        return value;
    }

    private static String text(JsonNode node, String field, int max) {
        JsonNode value = node.get(field);
        if (value == null || !value.isTextual() || value.textValue().isBlank() || value.textValue().length() > max) {
            throw invalid(field + " must be text of 1 to " + max + " characters.");
        }
        return value.textValue();
    }

    private static String optionalText(JsonNode node, String field) {
        return node.has(field) ? text(node, field, 1000) : null;
    }

    private static Integer integer(JsonNode node, String field, int min, int max, String where) {
        if (!node.has(field)) return null;
        JsonNode value = node.get(field);
        if (!value.isInt() || value.intValue() < min || value.intValue() > max) {
            throw invalid(where + ".policy." + field + " must be a whole number from " + min + " to " + max + ".");
        }
        return value.intValue();
    }

    private static IllegalArgumentException invalid(String message) {
        return new IllegalArgumentException(message);
    }
}
