package org.myweb.flowmat.domain.crm.repository;

import java.util.List;
import org.myweb.flowmat.domain.crm.domain.entity.CrmActivity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

public interface CrmActivityRepository extends JpaRepository<CrmActivity, String>, JpaSpecificationExecutor<CrmActivity> {
    /** Next steps not done yet. */
    List<CrmActivity> findAllByProjectIdAndNextStepIsNotNullAndNextStepDoneAtIsNull(String projectId);
}
