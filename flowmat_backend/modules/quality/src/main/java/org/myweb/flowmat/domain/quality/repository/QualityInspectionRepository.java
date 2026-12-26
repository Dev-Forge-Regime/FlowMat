package org.myweb.flowmat.domain.quality.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.quality.domain.entity.QualityInspection;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

public interface QualityInspectionRepository extends JpaRepository<QualityInspection, String>, JpaSpecificationExecutor<QualityInspection> {

    List<QualityInspection> findAllByProductionRunIdOrderByInspectedAtDesc(String productionRunId);

    List<QualityInspection> findAllByLotIdOrderByInspectedAtDesc(String lotId);

    List<QualityInspection> findAllByLotIdIn(Collection<String> lotIds);
}
