package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentCredit;
import org.springframework.data.jpa.repository.JpaRepository;

/** Read and written under the project's billing lock. */
public interface SupplierPaymentCreditRepository extends JpaRepository<SupplierPaymentCredit, SupplierPaymentCredit.Key> {
    List<SupplierPaymentCredit> findAllByPaymentIdIn(Collection<String> paymentIds);

    List<SupplierPaymentCredit> findAllByReturnIdInAndReleasedAtIsNull(Collection<String> returnIds);
}
