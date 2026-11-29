package org.myweb.flowmat.domain.workflow.application.publicapi;
import java.util.List;
import java.util.Optional;
/**
 * Published workflow revisions for production and flow runs; the caller checks project access. Workflows, processes and
 * ports themselves are read through WorkflowRunQuery (docs/architecture/adr/ADR-018-entity-boundary.md).
 */
public interface WorkflowProductionQuery {
    record Revision(String workflowRevisionId, String status, String snapshotJson, int revisionNo) { }
    Optional<Revision> findRevision(String id,String workflowId);
    Optional<Revision> latestPublishedRevision(String workflowId);
    /** A workflow of a project, by its name. */
    record ProjectWorkflow(String workflowId, String workflowName) { }
    /** The project's workflows that are not deleted, oldest first (docs/architecture/adr/ADR-055-order-to-plan.md decision 1). */
    List<ProjectWorkflow> projectWorkflows(String projectId);
}
