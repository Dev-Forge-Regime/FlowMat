package org.myweb.flowmat.domain.workflow.application.pack;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.workflow.api.dto.request.PackNodeCreateRequest;
import org.myweb.flowmat.domain.workflow.api.dto.request.ProcessCreateRequest;
import org.myweb.flowmat.domain.workflow.api.dto.request.ProcessExecutionPolicyRequest;
import org.myweb.flowmat.domain.workflow.api.dto.request.ProcessExecutorRequest;
import org.myweb.flowmat.domain.workflow.api.dto.request.ProcessIoCreateRequest;
import org.myweb.flowmat.domain.workflow.api.dto.response.DomainPackPinResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.DomainPackResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.PackNodeResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.ProcessExecutorResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.ProcessIoResponse;
import org.myweb.flowmat.domain.workflow.api.dto.response.ProcessResponse;
import org.myweb.flowmat.domain.workflow.application.ProcessExecutionPolicyService;
import org.myweb.flowmat.domain.workflow.application.ProcessExecutorService;
import org.myweb.flowmat.domain.workflow.application.ProcessIoService;
import org.myweb.flowmat.domain.workflow.application.ProcessService;
import org.myweb.flowmat.domain.workflow.domain.entity.Process;
import org.myweb.flowmat.domain.workflow.domain.entity.ProcessPackNode;
import org.myweb.flowmat.domain.workflow.repository.ProcessPackNodeRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Domain packs on a workflow (docs/architecture/adr/ADR-083-domain-pack-format.md): a node made from a pack's node type
 * is an ordinary node with its own ports, policy and executor, made through the same services and checks as by hand.
 * The pack only remembers where it came from, and publication pins the pack's version.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class DomainPackService {
    private final DomainPackRegistry registry;
    private final ProcessService processes;
    private final ProcessIoService ports;
    private final ProcessExecutionPolicyService policies;
    private final ProcessExecutorService executors;
    private final ProcessPackNodeRepository packNodes;
    private final ProjectAccess projects;

    public List<DomainPackResponse> list() {
        projects.requireCurrentUserId();
        return registry.list().stream().map(DomainPackService::response).toList();
    }

    /** One transaction: a refused port or setting leaves no half-made node. */
    @Transactional
    public PackNodeResponse addNode(String workflowId, PackNodeCreateRequest request) {
        if (request == null) throw bad("body is required.");
        DomainPack pack = registry.find(request.packId())
            .orElseThrow(() -> bad("Unknown packId " + request.packId() + "."));
        DomainPack.NodeType type = pack.nodeType(request.nodeTypeId())
            .orElseThrow(() -> bad("Pack " + pack.id() + " has no node type " + request.nodeTypeId() + "."));
        String name = request.processName() == null || request.processName().isBlank() ? type.title() : request.processName();
        ProcessResponse process = processes.createProcess(new ProcessCreateRequest(workflowId, name, null, null, null,
            request.posX(), request.posY(), null, null, type.description()));
        String processId = process.processId();
        List<ProcessIoResponse> made = new ArrayList<>();
        for (DomainPack.Port port : type.inputs()) made.add(port(processId, "input", port));
        for (DomainPack.Port port : type.outputs()) made.add(port(processId, "output", port));
        if (type.timeoutSeconds() != null || type.retryLimit() != null) {
            policies.set(processId, new ProcessExecutionPolicyRequest(type.timeoutSeconds(), type.retryLimit(), null, null,
                null, null, 0L));
        }
        ProcessExecutorResponse executor = type.executorId() == null ? null
            : executors.set(processId, new ProcessExecutorRequest(type.executorId(), type.config(), 0));
        ProcessPackNode row = new ProcessPackNode();
        row.setProcessId(processId);
        row.setPackId(pack.id());
        row.setNodeTypeId(type.id());
        row.setPackVersion(pack.version());
        row.setCreatedBy(projects.requireCurrentUserId());
        row.setCreatedAt(OffsetDateTime.now(ZoneOffset.UTC));
        packNodes.save(row);
        return new PackNodeResponse(process, made, executor, pack.id(), pack.version(), type.id());
    }

    /**
     * Called by publication: each pack the revision's nodes came from, at the version this server carries. A pack the
     * server no longer carries stops the publication (409).
     */
    public List<DomainPackPinResponse> snapshotPacks(List<Process> nodes) {
        if (nodes.isEmpty()) return List.of();
        Map<String, List<DomainPackPinResponse.Node>> byPack = new LinkedHashMap<>();
        Map<String, Integer> order = new HashMap<>();
        for (int index = 0; index < nodes.size(); index++) order.put(nodes.get(index).getProcessId(), index);
        List<ProcessPackNode> rows = new ArrayList<>(packNodes.findAllByProcessIdIn(order.keySet()));
        rows.sort(java.util.Comparator.comparing((ProcessPackNode row) -> row.getPackId())
            .thenComparing(row -> order.get(row.getProcessId())));
        for (ProcessPackNode row : rows) {
            byPack.computeIfAbsent(row.getPackId(), id -> new ArrayList<>())
                .add(new DomainPackPinResponse.Node(row.getProcessId(), row.getNodeTypeId()));
        }
        return byPack.entrySet().stream().map(entry -> {
            DomainPack pack = registry.find(entry.getKey()).orElseThrow(() -> new BusinessException(ErrorCode.CONFLICT,
                "Domain pack " + entry.getKey() + " is not on this server; its nodes cannot be published."));
            return new DomainPackPinResponse(pack.id(), pack.version(), List.copyOf(entry.getValue()));
        }).toList();
    }

    private ProcessIoResponse port(String processId, String direction, DomainPack.Port port) {
        return ports.createProcessIo(new ProcessIoCreateRequest(processId, null, port.name(), direction, null, null, null,
            null, null, "Y", null, null, port.resourceType(), port.schema(), port.validationRule()));
    }

    private static DomainPackResponse response(DomainPack pack) {
        return new DomainPackResponse(pack.id(), pack.version(), pack.title(), pack.description(), pack.nodeTypes().stream()
            .map(type -> new DomainPackResponse.NodeType(type.id(), type.title(), type.description(), type.executorId(),
                type.executorVersion(), type.config(), ports(type.inputs()), ports(type.outputs()), type.timeoutSeconds(),
                type.retryLimit()))
            .toList());
    }

    private static List<DomainPackResponse.Port> ports(List<DomainPack.Port> ports) {
        return ports.stream().map(port -> new DomainPackResponse.Port(port.name(), port.resourceType(), port.schema(),
            port.validationRule())).toList();
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
