package org.myweb.flowmat.domain.workflow.application.publicapi;

/**
 * Whether a project has an equipment, which a process requirement may name. Workflow defines it and production implements it, so
 * the flow platform does not build against MES (docs/architecture/adr/ADR-081-data-ownership-migration-plan.md decision 1).
 */
public interface ProjectEquipmentCheck {

    /** Whether the equipment exists, is not deleted and belongs to the project. Callers check access. */
    boolean exists(String projectId, String equipmentId);
}
