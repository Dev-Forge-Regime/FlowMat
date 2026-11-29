package org.myweb.flowmat.domain.sales.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipmentLine;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SalesShipmentLineRepository extends JpaRepository<SalesShipmentLine, String> {
    List<SalesShipmentLine> findAllByShipmentIdOrderByLineNo(String shipmentId);

    List<SalesShipmentLine> findAllByShipmentIdIn(Collection<String> shipmentIds);
}
