package org.myweb.flowmat.domain.workflow.application.pack;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorDescriptor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorOutcome;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorRequest;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutors;

/** Manifest checks (docs/architecture/adr/ADR-083-domain-pack-format.md decision 2): what passes and what stops a pack. */
class DomainPackRegistryTest {
    private final ObjectMapper mapper = new ObjectMapper();

    private final NodeExecutor transform = new NodeExecutor() {
        @Override public ExecutorDescriptor descriptor() {
            return new ExecutorDescriptor("data.transform", "1.0.0", ExecutorDescriptor.Kind.BUILTIN,
                ExecutorDescriptor.SideEffects.NONE, 10, "Data transform");
        }
        @Override public void validateConfig(JsonNode config) { }
        @Override public ExecutorOutcome execute(ExecutorRequest request) { return null; }
    };

    private final NodeExecutors executors = new NodeExecutors() {
        @Override public List<ExecutorDescriptor> list() { return List.of(transform.descriptor()); }
        @Override public Optional<NodeExecutor> find(String id) {
            return "data.transform".equals(id) ? Optional.of(transform) : Optional.empty();
        }
        @Override public Optional<NodeExecutor> find(String id, String version) {
            return find(id).filter(executor -> executor.descriptor().version().equals(version));
        }
    };

    @Test
    void aManifestWithItsExecutorAndPortsIsRead() throws Exception {
        DomainPack pack = DomainPackRegistry.read(mapper.readTree("""
            {"formatVersion": 1, "id": "demo", "version": "0.1.0", "title": "Demo",
             "nodeTypes": [{"id": "copy", "title": "Copy", "executor": {"id": "data.transform", "version": "1.0.0"},
                            "config": {"output": {"object": {}}},
                            "ports": {"outputs": [{"name": "out", "resourceType": "data",
                                                   "schema": {"type": "object", "properties": {"n": {"type": "number"}}}}]},
                            "policy": {"timeoutSeconds": 30}},
                           {"id": "look", "title": "Look"}]}
            """), executors);
        assertThat(pack.nodeTypes()).extracting(DomainPack.NodeType::id).containsExactly("copy", "look");
        assertThat(pack.nodeType("copy").orElseThrow().timeoutSeconds()).isEqualTo(30);
        assertThat(pack.nodeType("look").orElseThrow().executorId()).isNull();
    }

    @Test
    void anExecutorVersionTheServerDoesNotCarryOrAnUnknownFieldStopsThePack() throws Exception {
        assertThatThrownBy(() -> DomainPackRegistry.read(mapper.readTree("""
            {"formatVersion": 1, "id": "demo", "version": "0.1.0", "title": "Demo",
             "nodeTypes": [{"id": "copy", "title": "Copy", "executor": {"id": "data.transform", "version": "2.0.0"}}]}
            """), executors)).hasMessage("nodeType copy needs executor data.transform 2.0.0, which this server does not carry.");
        assertThatThrownBy(() -> DomainPackRegistry.read(mapper.readTree("""
            {"formatVersion": 1, "id": "demo", "version": "0.1.0", "title": "Demo", "permissions": ["db"],
             "nodeTypes": [{"id": "look", "title": "Look"}]}
            """), executors)).hasMessage("manifest has an unknown field permissions.");
    }

    @Test
    void formatTwoReadsAListPortAndFormatOneRefusesIt() throws Exception {
        String manifest = """
            {"formatVersion": %d, "id": "demo", "version": "0.2.0", "title": "Demo",
             "nodeTypes": [{"id": "look", "title": "Look",
                            "ports": {"inputs": [{"name": "signal", "resourceType": "signal",
                              "schema": {"type": "object", "properties": {"samples": %s}, "required": ["samples"]}}]}}]}
            """;
        String list = "{\"type\": \"array\", \"items\": {\"type\": \"number\"}}";
        DomainPack pack = DomainPackRegistry.read(mapper.readTree(manifest.formatted(2, list)), executors);
        assertThat(pack.formatVersion()).isEqualTo(2);
        assertThat(pack.nodeType("look").orElseThrow().inputs().get(0).schema().path("properties").path("samples")
            .path("items").path("type").asText()).isEqualTo("number");

        assertThatThrownBy(() -> DomainPackRegistry.read(mapper.readTree(manifest.formatted(1, list)), executors))
            .hasMessage("nodeType look.ports.inputs signal: formatVersion 1 has no list type; use formatVersion 2.");
        assertThatThrownBy(() -> DomainPackRegistry.read(mapper.readTree(manifest.formatted(2,
            "{\"type\": \"array\", \"items\": {\"type\": \"array\"}}")), executors))
            .hasMessage("nodeType look.ports.inputs signal: schemaJson.properties.samples.items.type must be string, "
                + "number, or boolean.");
        assertThatThrownBy(() -> DomainPackRegistry.read(mapper.readTree(manifest.formatted(3, list)), executors))
            .hasMessage("formatVersion must be 1 or 2.");
    }

    @Test
    void versionsCompareByNumber() {
        assertThat(DomainPackRegistry.compareVersions("0.10.0", "0.9.0")).isPositive();
        assertThat(DomainPackRegistry.compareVersions("0.1.0", "0.2.0")).isNegative();
        assertThat(DomainPackRegistry.compareVersions("1.0.0", "1.0.0")).isZero();
    }
}
