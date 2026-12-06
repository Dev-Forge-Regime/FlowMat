package org.myweb.flowmat.domain.workflow.application.publicapi.executor;

import java.util.List;
import java.util.Optional;

/** The executors this server carries, one version of each (ADR-082 decision 4). */
public interface NodeExecutors {
    List<ExecutorDescriptor> list();

    /** The executor of this id, whatever its version. */
    Optional<NodeExecutor> find(String executorId);

    /** The executor of this id only if it is exactly the version a revision pinned. */
    Optional<NodeExecutor> find(String executorId, String version);
}
