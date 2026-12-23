package org.myweb.flowmat.domain.workflow.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.cfg.JsonNodeFeature;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.workflow.repository.ProcessPackNodeRepository;
import org.myweb.flowmat.domain.workflow.application.pack.DomainPackRegistry;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.workflow.api.dto.request.ProcessExecutorRequest;
import org.myweb.flowmat.domain.workflow.api.dto.response.NodeExecutorDescriptorResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.NodeExecutorPinResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.ProcessExecutorResponse;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorDescriptor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutors;
import org.myweb.flowmat.domain.workflow.domain.entity.Process;
import org.myweb.flowmat.domain.workflow.domain.entity.ProcessExecutor;
import org.myweb.flowmat.domain.workflow.domain.entity.Workflow;
import org.myweb.flowmat.domain.workflow.repository.ProcessExecutionBindingRepository;
import org.myweb.flowmat.domain.workflow.repository.ProcessExecutorRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * A draft node's built-in executor (docs/architecture/adr/ADR-082-node-executor-spi.md decision 4). Settings are checked
 * by the executor when saved and again when published; publication pins the executor's version.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ProcessExecutorService {
    private static final Set<String> GATEWAYS = Set.of("exclusive", "join", "split");
    private static final int MAX_CONFIG_CHARS = 65_536;
    private final WorkflowAccessService access;
    private final ProcessExecutorRepository executors;
    private final ProcessExecutionBindingRepository httpBindings;
    private final NodeExecutors registry;
    private final ProcessPackNodeRepository packNodes;
    private final DomainPackRegistry packs;
    private final ProjectAccess projects;
    private final EntityManager entities;
    private final ObjectMapper json;

    public List<NodeExecutorDescriptorResponse> descriptors() {
        projects.requireCurrentUserId();
        return registry.list().stream().map(descriptor -> new NodeExecutorDescriptorResponse(descriptor.id(),
            descriptor.version(), descriptor.kind().name().toLowerCase(Locale.ROOT),
            descriptor.sideEffects().name().toLowerCase(Locale.ROOT), descriptor.timeoutSeconds(), descriptor.title(),
            registry.find(descriptor.id()).map(NodeExecutor::unavailableReason).orElse(null),
            registry.find(descriptor.id()).map(NodeExecutor::settings).orElse(List.of())))
            .toList();
    }

    public ProcessExecutorResponse get(String processId) {
        Process process = access.requireProcessReadAccess(processId);
        access.requireWorkflowReadAccess(process.getWorkflowId());
        return executors.findById(processId).map(this::response)
            .orElseGet(() -> new ProcessExecutorResponse(processId, null, null, null, 0, null));
    }

    /** Sets, replaces or (executorId null) removes the node's executor. A stale expectedVersion is 409. */
    @Transactional
    public ProcessExecutorResponse set(String processId, ProcessExecutorRequest request) {
        if (request == null || request.expectedVersion() == null || request.expectedVersion() < 0) {
            throw invalid("expectedVersion is required, a nonnegative integer.");
        }
        Process process = access.requireProcessWriteAccess(processId);
        Workflow workflow = access.requireWorkflowWriteAccess(process.getWorkflowId());
        // Publication takes the same lock, so a revision never sees half a change.
        entities.refresh(workflow, LockModeType.PESSIMISTIC_WRITE);
        if (!"N".equals(workflow.getDeletedYn())) throw new BusinessException(ErrorCode.NOT_FOUND);
        ProcessExecutor row = executors.findById(processId).orElse(null);
        long version = row == null ? 0 : row.getVersion();
        if (request.expectedVersion() != version) {
            throw conflict("expectedVersion changed; reload the node's executor before saving.");
        }
        if (request.executorId() == null) {
            if (request.config() != null) throw invalid("config cannot be supplied without executorId.");
            if (row != null) executors.delete(row);
            return new ProcessExecutorResponse(processId, null, null, null, 0, null);
        }
        requireOrdinary(process);
        if (httpBindings.findById(processId).filter(binding -> binding.getProfileVersionId() != null).isPresent()) {
            throw conflict("This node already runs through an HTTP binding; remove it before choosing an executor.");
        }
        NodeExecutor executor = registry.find(request.executorId())
            .orElseThrow(() -> invalid("Unknown executorId " + request.executorId() + "."));
        JsonNode config = request.config() == null ? json.createObjectNode() : request.config();
        executor.validateConfig(config);
        String text = write(config);
        if (text.length() > MAX_CONFIG_CHARS) throw invalid("config must not exceed " + MAX_CONFIG_CHARS + " characters.");
        requireStorable(config);
        if (row != null && row.getExecutorId().equals(request.executorId()) && Objects.equals(read(row.getConfigJson()), config)) {
            return response(row);
        }
        if (row == null) {
            row = new ProcessExecutor();
            row.setProcessId(processId);
        }
        row.setExecutorId(request.executorId());
        row.setConfigJson(text);
        row.setVersion(version + 1);
        row.setUpdatedBy(projects.requireCurrentUserId());
        row.setUpdatedAt(OffsetDateTime.now(ZoneOffset.UTC));
        return response(executors.save(row));
    }

    /** True when the node has an executor; an HTTP binding is refused on such a node. */
    public boolean hasExecutor(String processId) {
        return executors.existsById(processId);
    }

    /** Those of the processes whose executor may change another system (sideEffects EXTERNAL, ADR-082 decision 2). */
    Set<String> externalProcessIds(Collection<String> processIds) {
        if (processIds.isEmpty()) return Set.of();
        return executors.findAllByProcessIdIn(processIds).stream()
            .filter(row -> registry.find(row.getExecutorId())
                .filter(executor -> executor.descriptor().sideEffects() == ExecutorDescriptor.SideEffects.EXTERNAL).isPresent())
            .map(ProcessExecutor::getProcessId).collect(Collectors.toSet());
    }

    /**
     * Called by publication under its workflow lock: each node's executor at the version this server carries. Settings
     * that the executor no longer accepts stop the publication (409).
     */
    public List<NodeExecutorPinResponse> snapshotExecutors(List<Process> processes) {
        if (processes.isEmpty()) return List.of();
        Map<String, ProcessExecutor> byProcess = new HashMap<>();
        for (ProcessExecutor row : executors.findAllByProcessIdIn(processes.stream().map(Process::getProcessId).toList())) {
            byProcess.put(row.getProcessId(), row);
        }
        return processes.stream().filter(process -> byProcess.containsKey(process.getProcessId())).map(process -> {
            ProcessExecutor row = byProcess.get(process.getProcessId());
            NodeExecutor executor = registry.find(row.getExecutorId()).orElseThrow(() -> conflict("Process "
                + process.getProcessId() + " uses executor " + row.getExecutorId() + ", which this server does not carry."));
            JsonNode config = read(row.getConfigJson());
            try {
                requireOrdinary(process);
                executor.validateConfig(config);
            } catch (BusinessException rejected) {
                throw conflict("Process " + process.getProcessId() + " has executor settings that "
                    + row.getExecutorId() + " does not accept: " + rejected.getMessage());
            }
            return new NodeExecutorPinResponse(process.getProcessId(), row.getExecutorId(),
                executor.descriptor().version(), config);
        }).toList();
    }

    private static void requireOrdinary(Process process) {
        if (process.getNodeType() != null && GATEWAYS.contains(process.getNodeType().toLowerCase(Locale.ROOT))) {
            throw conflict("Gateway processes cannot have an executor.");
        }
    }

    private static void requireStorable(JsonNode config) {
        // JSON allows escaped NUL and isolated surrogate code units; PostgreSQL jsonb does not.
        ArrayDeque<JsonNode> pending = new ArrayDeque<>();
        pending.add(config);
        while (!pending.isEmpty()) {
            JsonNode node = pending.removeLast();
            if (node.isTextual()) StorableText.require(node.textValue(), "config");
            else if (node.isObject()) node.fields().forEachRemaining(entry -> {
                StorableText.require(entry.getKey(), "config");
                pending.add(entry.getValue());
            });
            else if (node.isArray()) node.forEach(pending::add);
        }
    }

    private ProcessExecutorResponse response(ProcessExecutor row) {
        String version = registry.find(row.getExecutorId()).map(executor -> executor.descriptor().version()).orElse(null);
        return new ProcessExecutorResponse(row.getProcessId(), row.getExecutorId(), version, read(row.getConfigJson()),
            row.getVersion(), packDefault(row));
    }

    private ProcessExecutorResponse.PackDefault packDefault(ProcessExecutor row) {
        return packNodes.findById(row.getProcessId())
            .flatMap(origin -> packs.find(origin.getPackId(), origin.getPackVersion())
                .flatMap(pack -> pack.nodeType(origin.getNodeTypeId())
                    .filter(type -> row.getExecutorId().equals(type.executorId()))
                    .map(type -> new ProcessExecutorResponse.PackDefault(pack.id(), pack.version(), type.id(),
                        type.config()))))
            .orElse(null);
    }

    private JsonNode read(String value) {
        try {
            return json.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                .without(JsonNodeFeature.STRIP_TRAILING_BIGDECIMAL_ZEROES).readTree(value);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Stored executor settings are invalid.", exception);
        }
    }

    private String write(JsonNode value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Executor settings could not be saved.", exception);
        }
    }

    private static BusinessException invalid(String message) { return new BusinessException(ErrorCode.BAD_REQUEST, message); }
    private static BusinessException conflict(String message) { return new BusinessException(ErrorCode.CONFLICT, message); }
}
