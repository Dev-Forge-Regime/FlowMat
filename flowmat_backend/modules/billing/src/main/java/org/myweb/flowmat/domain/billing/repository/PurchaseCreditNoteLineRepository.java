package org.myweb.flowmat.domain.billing.repository;

import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNoteLine;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Collection;
import java.util.List;

public interface PurchaseCreditNoteLineRepository extends JpaRepository<PurchaseCreditNoteLine, String> {
    List<PurchaseCreditNoteLine> findAllByCreditNoteIdIn(Collection<String> creditNoteIds);
}
