package org.myweb.flowmat.domain.workflow.application.executor;

import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.ExecutorDescriptor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutor;
import org.myweb.flowmat.domain.workflow.application.publicapi.executor.NodeExecutors;
import org.springframework.stereotype.Component;

/** Every NodeExecutor bean of the server, by id. Two of the same id stop the server from starting (ADR-082 decision 4). */
@Component
class NodeExecutorRegistry implements NodeExecutors {
    private final Map<String, NodeExecutor> byId = new TreeMap<>();

    NodeExecutorRegistry(List<NodeExecutor> executors) {
        for (NodeExecutor executor : executors) {
            String id = executor.descriptor().id();
            if (byId.putIfAbsent(id, executor) != null) {
                throw new IllegalStateException("Two node executors have the id " + id + ".");
            }
        }
    }

    @Override
    public List<ExecutorDescriptor> list() {
        return byId.values().stream().map(NodeExecutor::descriptor)
            .sorted(Comparator.comparing(ExecutorDescriptor::id)).toList();
    }

    @Override
    public Optional<NodeExecutor> find(String executorId) {
        return Optional.ofNullable(executorId == null ? null : byId.get(executorId));
    }

    @Override
    public Optional<NodeExecutor> find(String executorId, String version) {
        return find(executorId).filter(executor -> executor.descriptor().version().equals(version));
    }
}
