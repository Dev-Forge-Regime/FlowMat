package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.CreditedReturn;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CreditedReturnRepository extends JpaRepository<CreditedReturn, String> {
    List<CreditedReturn> findAllByReturnIdIn(Collection<String> returnIds);

    List<CreditedReturn> findAllByCreditNoteId(String creditNoteId);
}
