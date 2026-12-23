package org.myweb.flowmat.domain.billing.repository;

import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentRelease;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PaymentReleaseRepository extends JpaRepository<PaymentRelease, String> {
    List<PaymentRelease> findAllByProjectIdAndRequestId(String projectId, String requestId);
}
