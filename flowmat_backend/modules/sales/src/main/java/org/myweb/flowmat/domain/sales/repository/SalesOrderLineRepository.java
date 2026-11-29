package org.myweb.flowmat.domain.sales.repository;

import java.util.Collection;
import java.util.List;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SalesOrderLineRepository extends JpaRepository<SalesOrderLine, String> {
    List<SalesOrderLine> findAllBySalesOrderIdOrderByLineNo(String salesOrderId);

    List<SalesOrderLine> findAllBySalesOrderIdIn(Collection<String> salesOrderIds);

    @Modifying(flushAutomatically = true, clearAutomatically = false)
    @Query("delete from SalesOrderLine l where l.salesOrderId = :id")
    int deleteAllOfOrder(@Param("id") String salesOrderId);
}
