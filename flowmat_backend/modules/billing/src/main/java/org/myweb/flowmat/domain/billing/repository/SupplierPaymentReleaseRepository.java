package org.myweb.flowmat.domain.billing.repository;

import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentRelease;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SupplierPaymentReleaseRepository extends JpaRepository<SupplierPaymentRelease, String> {
    List<SupplierPaymentRelease> findAllByProjectIdAndRequestId(String projectId, String requestId);
}
