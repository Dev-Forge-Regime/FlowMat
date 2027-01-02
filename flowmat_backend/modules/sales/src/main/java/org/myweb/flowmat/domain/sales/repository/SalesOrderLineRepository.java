package org.myweb.flowmat.domain.sales.repository;

import java.math.BigDecimal;
import java.time.LocalDate;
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
            l.dueDate as ownDueDate, (select coalesce(sum(s.quantity), 0) from SalesShipmentLine s, SalesShipment h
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
        /** The line's own day; empty when it follows the order's (ADR-120). */
        LocalDate getOwnDueDate();
        BigDecimal getSent();
        /** Came back to be sent again. */
        BigDecimal getReplaced();
    }

    /**
     * The newest prices of a customer's orders that were confirmed, at most so many for an item (ADR-118). A closed order counts:
     * its price was agreed. A quote and a cancelled order do not.
     */
    @Query(value = """
        select p.item_id as "itemId", p.sales_order_id as "salesOrderId", p.order_number as "orderNumber", p.order_date as "orderDate",
            p.quantity as "quantity", p.unit_code as "unitCode", p.unit_price as "unitPrice"
        from (select l.item_id, l.quantity, l.unit_code, l.unit_price, o.sales_order_id, o.order_number, o.order_date,
                row_number() over (partition by l.item_id order by o.order_date desc, o.confirmed_at desc, l.line_no) as nth
              from sales_order_line l join sales_order o on o.sales_order_id = l.sales_order_id
              where o.project_id = :projectId and o.partner_id = :partnerId and o.status in ('confirmed', 'closed')) p
        where p.nth <= :perItem
        order by p.item_id, p.nth
        """, nativeQuery = true)
    List<PastPrice> findPastPrices(@Param("projectId") String projectId, @Param("partnerId") String partnerId,
                                   @Param("perItem") int perItem);

    interface PastPrice {
        String getItemId();
        String getSalesOrderId();
        String getOrderNumber();
        LocalDate getOrderDate();
        BigDecimal getQuantity();
        String getUnitCode();
        BigDecimal getUnitPrice();
    }

    @Modifying(flushAutomatically = true, clearAutomatically = false)
    @Query("delete from SalesOrderLine l where l.salesOrderId = :id")
    int deleteAllOfOrder(@Param("id") String salesOrderId);
}
