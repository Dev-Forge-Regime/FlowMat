package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentAllocation;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PaymentAllocationRepository extends JpaRepository<PaymentAllocation, String> {
    List<PaymentAllocation> findAllByProjectIdAndReleasedAtIsNull(String projectId);

    List<PaymentAllocation> findAllByInvoiceIdInAndReleasedAtIsNull(Collection<String> invoiceIds);

    List<PaymentAllocation> findAllByPaymentIdIn(Collection<String> paymentIds);

    boolean existsByPaymentIdAndRequestId(String paymentId, String requestId);
}
