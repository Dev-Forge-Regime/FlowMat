package org.myweb.flowmat.domain.equipment.repository;

import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.equipment.domain.entity.EquipmentSchedule;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EquipmentScheduleRepository extends JpaRepository<EquipmentSchedule, String> {
    List<EquipmentSchedule> findAllByEquipmentId(String equipmentId);
    Optional<EquipmentSchedule> findByScheduleIdAndEquipmentId(String scheduleId, String equipmentId);
}
