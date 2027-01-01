package org.myweb.flowmat.domain.equipment.repository;

import java.util.List;
import org.myweb.flowmat.domain.equipment.domain.entity.EquipmentDayHistory;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EquipmentDayHistoryRepository extends JpaRepository<EquipmentDayHistory, String> {
    List<EquipmentDayHistory> findTop100ByEquipmentIdOrderBySavedAtDescHistoryIdDesc(String equipmentId);
}
