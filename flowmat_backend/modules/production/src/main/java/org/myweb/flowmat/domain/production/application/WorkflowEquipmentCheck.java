package org.myweb.flowmat.domain.production.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.equipment.application.publicapi.EquipmentQuery;
import org.myweb.flowmat.domain.workflow.application.publicapi.ProjectEquipmentCheck;
import org.springframework.stereotype.Component;

/** Answers workflow's question about an equipment that a process requirement names. */
@Component
@RequiredArgsConstructor
class WorkflowEquipmentCheck implements ProjectEquipmentCheck {

    private final EquipmentQuery equipmentQuery;

    @Override
    public boolean exists(String projectId, String equipmentId) {
        return equipmentQuery.findProjectEquipment(projectId, equipmentId).isPresent();
    }
}
