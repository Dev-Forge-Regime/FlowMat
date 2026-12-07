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
}
