package org.myweb.flowmat.domain.billing.repository;

import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.BankPayeeMemory;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BankPayeeMemoryRepository extends JpaRepository<BankPayeeMemory, String> {
    List<BankPayeeMemory> findAllByProjectId(String projectId);
}
