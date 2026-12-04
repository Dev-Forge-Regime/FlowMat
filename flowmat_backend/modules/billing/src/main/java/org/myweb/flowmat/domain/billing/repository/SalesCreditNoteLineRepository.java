package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNoteLine;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SalesCreditNoteLineRepository extends JpaRepository<SalesCreditNoteLine, String> {
    List<SalesCreditNoteLine> findAllByCreditNoteIdIn(Collection<String> creditNoteIds);
}
