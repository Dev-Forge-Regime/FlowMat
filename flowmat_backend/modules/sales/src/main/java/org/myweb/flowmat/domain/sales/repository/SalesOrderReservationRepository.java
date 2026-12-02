package org.myweb.flowmat.domain.sales.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderReservation;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Callers lock the sales order first: every change of an order's reservations happens under its row lock. */
public interface SalesOrderReservationRepository extends JpaRepository<SalesOrderReservation, String> {
    List<SalesOrderReservation> findAllBySalesOrderIdIn(Collection<String> salesOrderIds);

    List<SalesOrderReservation> findAllBySalesOrderIdOrderByCreatedAtAscReservationIdAsc(String salesOrderId);

    Optional<SalesOrderReservation> findByOrderLineIdAndInventoryId(String orderLineId, String inventoryId);

    /** The order of a reservation, read without loading it, so the reservation is loaded only once its order is locked. */
    @Query("select r.salesOrderId from SalesOrderReservation r where r.reservationId = :id")
    Optional<String> findOrderIdOf(@Param("id") String reservationId);
}
