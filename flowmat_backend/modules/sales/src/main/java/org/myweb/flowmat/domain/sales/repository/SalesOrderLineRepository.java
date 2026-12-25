package org.myweb.flowmat.domain.sales.repository;

import java.math.BigDecimal;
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

    /** The lines of the project's confirmed orders with what left on them, on shipments that are not cancelled. */
    @Query("""
        select l.lineId as lineId, l.salesOrderId as salesOrderId, l.quantity as quantity, l.unitPrice as unitPrice,
            (select coalesce(sum(s.quantity), 0) from SalesShipmentLine s, SalesShipment h
              where s.orderLineId = l.lineId and h.shipmentId = s.shipmentId and h.status = 'shipped') as sent,
            (select coalesce(sum(r.quantity), 0) from SalesReturn r
              where r.salesOrderId = l.salesOrderId and r.orderLineId = l.lineId and r.status = 'returned' and r.replaceYn = 'Y') as replaced
        from SalesOrderLine l, SalesOrder o
        where o.salesOrderId = l.salesOrderId and o.projectId = :projectId and o.status = 'confirmed'
        """)
    List<ConfirmedLine> findConfirmedLines(@Param("projectId") String projectId);

    interface ConfirmedLine {
        String getLineId();
        String getSalesOrderId();
        BigDecimal getQuantity();
        BigDecimal getUnitPrice();
        BigDecimal getSent();
        /** Came back to be sent again. */
        BigDecimal getReplaced();
    }

    @Modifying(flushAutomatically = true, clearAutomatically = false)
    @Query("delete from SalesOrderLine l where l.salesOrderId = :id")
    int deleteAllOfOrder(@Param("id") String salesOrderId);
}
