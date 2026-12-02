package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockMovementCommand;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockMovementCommand.Kind;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockMovementCommand.StockMovement;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderReservation;
import org.myweb.flowmat.domain.sales.repository.SalesOrderReservationRepository;
import org.springframework.stereotype.Component;

/**
 * The stock sales order lines hold (docs/architecture/adr/ADR-066-sales-order-reservations.md), as the order, its shipments and
 * its cancellation read and release it. Callers hold the order's row lock; stock moves through inventory's public command only.
 */
@Component
@RequiredArgsConstructor
class SalesReservations {
    /** The ledger reference of the reserve and release movements of a reservation. */
    static final String REFERENCE = "sales_order_reservation";

    private final SalesOrderReservationRepository reservations;
    private final StockMovementCommand movements;

    /** The reservations of these orders that still hold stock, by order line id, oldest first. */
    Map<String, List<SalesOrderReservation>> holding(Collection<String> salesOrderIds) {
        if (salesOrderIds.isEmpty()) {
            return Map.of();
        }
        return reservations.findAllBySalesOrderIdIn(salesOrderIds).stream()
            .filter(one -> one.held().signum() > 0)
            .sorted(java.util.Comparator.comparing(SalesOrderReservation::getCreatedAt).thenComparing(SalesOrderReservation::getReservationId))
            .collect(Collectors.groupingBy(SalesOrderReservation::getOrderLineId));
    }

    /** What each order line still holds, by line id; lines holding nothing are left out. */
    Map<String, BigDecimal> heldByLine(Collection<String> salesOrderIds) {
        return holding(salesOrderIds).entrySet().stream().collect(Collectors.toMap(Map.Entry::getKey,
            entry -> entry.getValue().stream().map(SalesOrderReservation::held).reduce(BigDecimal.ZERO, BigDecimal::add)));
    }

    /** Gives back what the reservation still holds, with a release movement; one holding nothing is left as it is. */
    void release(SalesOrderReservation reservation, String note, String actor) {
        BigDecimal held = reservation.held();
        if (held.signum() <= 0) {
            return;
        }
        movements.apply(new StockMovement(reservation.getInventoryId(), Kind.RELEASE, BigDecimal.ZERO, held.negate(), REFERENCE,
            reservation.getReservationId(), note, null, actor));
        reservation.setReleasedQuantity(reservation.getReleasedQuantity().add(held));
        reservation.setUpdatedAt(now());
        reservations.saveAndFlush(reservation);
    }

    /** Releases everything the order still holds, as cancelling it does (ADR-066 decision 6). */
    void releaseAll(String salesOrderId, String note, String actor) {
        for (SalesOrderReservation reservation : reservations.findAllBySalesOrderIdOrderByCreatedAtAscReservationIdAsc(salesOrderId)) {
            release(reservation, note, actor);
        }
    }

    static OffsetDateTime now() {
        return OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }
}
