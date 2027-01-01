package org.myweb.flowmat.domain.equipment.repository;

import java.util.List;
import org.myweb.flowmat.domain.equipment.domain.entity.EquipmentSetupChangeover;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EquipmentSetupChangeoverRepository extends JpaRepository<EquipmentSetupChangeover,String> {
    List<EquipmentSetupChangeover> findAllByEquipmentIdAndDeletedYnOrderByPriorityAsc(String equipmentId,String deletedYn);
}
