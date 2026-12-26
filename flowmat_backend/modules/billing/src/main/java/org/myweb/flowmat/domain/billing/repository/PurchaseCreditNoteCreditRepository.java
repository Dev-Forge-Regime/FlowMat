package org.myweb.flowmat.domain.billing.repository;

import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNoteCredit;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Collection;
import java.util.List;

public interface PurchaseCreditNoteCreditRepository extends JpaRepository<PurchaseCreditNoteCredit, PurchaseCreditNoteCredit.Key> {
    List<PurchaseCreditNoteCredit> findAllByCreditNoteIdIn(Collection<String> creditNoteIds);

    List<PurchaseCreditNoteCredit> findAllByReturnIdInAndReleasedAtIsNull(Collection<String> returnIds);
}
