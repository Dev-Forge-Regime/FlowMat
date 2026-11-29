package org.myweb.flowmat.domain.crm.repository;

import java.util.List;
import org.myweb.flowmat.domain.crm.domain.entity.CrmContact;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CrmContactRepository extends JpaRepository<CrmContact, String> {
    List<CrmContact> findAllByProjectId(String projectId);
}
