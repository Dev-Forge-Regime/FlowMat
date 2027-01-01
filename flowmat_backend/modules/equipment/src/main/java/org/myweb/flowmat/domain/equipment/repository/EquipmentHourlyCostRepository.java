package org.myweb.flowmat.domain.equipment.repository;

import org.myweb.flowmat.domain.equipment.domain.entity.EquipmentHourlyCost;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EquipmentHourlyCostRepository extends JpaRepository<EquipmentHourlyCost, String> {
}
