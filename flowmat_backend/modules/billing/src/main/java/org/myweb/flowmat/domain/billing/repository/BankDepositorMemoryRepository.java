package org.myweb.flowmat.domain.billing.repository;

import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.BankDepositorMemory;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BankDepositorMemoryRepository extends JpaRepository<BankDepositorMemory, String> {
    List<BankDepositorMemory> findAllByProjectId(String projectId);
}
