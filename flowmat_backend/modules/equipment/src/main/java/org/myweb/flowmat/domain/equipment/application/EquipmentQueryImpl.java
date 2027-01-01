package org.myweb.flowmat.domain.equipment.application;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.OptionalInt;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.equipment.application.publicapi.CatalogEquipmentView;
import org.myweb.flowmat.domain.equipment.application.publicapi.EquipmentQuery;
import org.myweb.flowmat.domain.equipment.application.publicapi.EquipmentSlot;
import org.myweb.flowmat.domain.equipment.application.publicapi.EquipmentWindow;
import org.myweb.flowmat.domain.equipment.domain.entity.Equipment;
import org.myweb.flowmat.domain.equipment.repository.EquipmentRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class EquipmentQueryImpl implements EquipmentQuery {

    private static final String NOT_DELETED = "N";

    private final EquipmentRepository equipmentRepository;
    private final EquipmentScheduleService equipmentScheduleService;
    private final EquipmentChangeoverService equipmentChangeoverService;

    @Override
    public Optional<CatalogEquipmentView> findProjectEquipment(String projectId, String equipmentId) {
        return equipmentRepository.findByEquipmentIdAndDeletedYn(equipmentId, NOT_DELETED)
            .filter(equipment -> Objects.equals(projectId, equipment.getProjectId()))
            .map(EquipmentQueryImpl::equipmentView);
    }

    @Override
    public List<CatalogEquipmentView> findProjectEquipments(String projectId) {
        return equipmentRepository.findAllByProjectIdAndDeletedYnOrderByCreatedAtDesc(projectId, NOT_DELETED).stream()
            .map(EquipmentQueryImpl::equipmentView)
            .toList();
    }

    @Override
    public Optional<EquipmentWindow> equipmentWindow(String equipmentId, OffsetDateTime from, OffsetDateTime to) {
        return equipmentRepository.findByEquipmentIdAndDeletedYn(equipmentId, NOT_DELETED)
            .map(equipment -> equipmentScheduleService.window(equipment, from, to))
            .map(window -> new EquipmentWindow(window.calendarSet(), window.availableHours(), window.downtimeHours()));
    }

    private static CatalogEquipmentView equipmentView(Equipment equipment) {
        return new CatalogEquipmentView(equipment.getEquipmentId(), equipment.getProjectId(), equipment.getEquipmentCode(),
            equipment.getEquipmentName(), equipment.getEquipmentStatus(), equipment.getCapacityPerHour(), equipment.getEfficiencyPercent(),
            "Y".equals(equipment.getConcurrentWorkOrdersYn()), equipment.getConcurrentWorkOrdersLimit());
    }

    @Override
    public Optional<EquipmentSlot> earliestSlot(String equipmentId, OffsetDateTime from, long seconds) {
        return equipmentRepository.findByEquipmentIdAndDeletedYn(equipmentId, NOT_DELETED)
            .flatMap(equipment -> equipmentScheduleService.earliestSlot(equipment, from, seconds));
    }

    @Override
    public Optional<List<EquipmentSlot>> availableSlots(String equipmentId, OffsetDateTime from, OffsetDateTime to) {
        return equipmentRepository.findByEquipmentIdAndDeletedYn(equipmentId, NOT_DELETED)
            .map(equipment -> equipmentScheduleService.availableSlots(equipment, from, to));
    }

    @Override
    public OptionalInt changeoverMinutes(String equipmentId, String fromItemId, String toItemId) {
        return equipmentChangeoverService.changeover(equipmentId, fromItemId, toItemId)
            .map(match -> OptionalInt.of(match.minutes()))
            .orElseGet(OptionalInt::empty);
    }
}
