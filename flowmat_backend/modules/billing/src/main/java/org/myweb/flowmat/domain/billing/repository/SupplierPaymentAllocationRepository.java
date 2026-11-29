package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentAllocation;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SupplierPaymentAllocationRepository extends JpaRepository<SupplierPaymentAllocation, String> {
    List<SupplierPaymentAllocation> findAllByProjectIdAndReleasedAtIsNull(String projectId);

    List<SupplierPaymentAllocation> findAllByInvoiceIdInAndReleasedAtIsNull(Collection<String> invoiceIds);

    List<SupplierPaymentAllocation> findAllByPaymentIdIn(Collection<String> paymentIds);

    boolean existsByPaymentIdAndRequestId(String paymentId, String requestId);
}
