package org.myweb.flowmat.domain.project.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * {@link ProjectAccess} as the ERP modules are given it ({@link ProjectAccessConfiguration}): who may write and, inside a transaction
 * that writes, whether the project's ERP is still here (ADR-124 decision 2). A read that asks for write access stays possible.
 */
@RequiredArgsConstructor
class ErpProjectAccess implements ProjectAccess {
    private final ProjectAccessService access;
    private final ErpWriteGate gate;

    @Override
    public String requireCurrentUserId() {
        return access.requireCurrentUserId();
    }

    @Override
    public void requireProjectReadAccess(String projectId) {
        access.requireProjectReadAccess(projectId);
    }

    @Override
    public void requireProjectReadAccess(String projectId, String userId) {
        access.requireProjectReadAccess(projectId, userId);
    }

    @Override
    public void requireProjectWriteAccess(String projectId) {
        access.requireProjectWriteAccess(projectId);
        requireErpHere(projectId);
    }

    @Override
    public void requireProjectWriteAccess(String projectId, String userId) {
        access.requireProjectWriteAccess(projectId, userId);
        requireErpHere(projectId);
    }

    @Override
    public void requireProjectOwnerAccess(String projectId) {
        access.requireProjectOwnerAccess(projectId);
        requireErpHere(projectId);
    }

    @Override
    public String resolveCurrentUserRole(String projectId) {
        return access.resolveCurrentUserRole(projectId);
    }

    private void requireErpHere(String projectId) {
        if (TransactionSynchronizationManager.isActualTransactionActive()
            && !TransactionSynchronizationManager.isCurrentTransactionReadOnly()) {
            gate.requireErpHere(projectId);
        }
    }
}
