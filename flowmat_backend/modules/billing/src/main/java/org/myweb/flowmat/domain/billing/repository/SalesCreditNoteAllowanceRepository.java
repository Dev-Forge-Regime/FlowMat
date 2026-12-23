package org.myweb.flowmat.domain.billing.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNoteAllowance;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SalesCreditNoteAllowanceRepository extends JpaRepository<SalesCreditNoteAllowance, String> {
    List<SalesCreditNoteAllowance> findAllByCreditNoteIdIn(Collection<String> creditNoteIds);

    List<SalesCreditNoteAllowance> findAllByShipmentLineIdIn(Collection<String> shipmentLineIds);
}
