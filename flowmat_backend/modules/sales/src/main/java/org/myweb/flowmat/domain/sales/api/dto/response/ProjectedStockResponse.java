package org.myweb.flowmat.domain.sales.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * An item's stock day by day (docs/architecture/adr/ADR-114-projected-stock.md). {@code available} is what a shipment could take
 * today; {@code moves} change it in order, each with what is then left. {@code uncertain} are purchases with no day, or whose day
 * has passed, and what open work orders make for no counted order line: they are in no balance. {@code uncountedWorkOrders} are the
 * numbers of open work orders whose materials cannot be worked out. {@code shortOn} is the first day it ends below 0, null when it
 * does not. {@code earliestShipOn} is the first day {@code quantity} can leave without leaving a later need short, and
 * {@code shipWindows} every stretch of days it can, as a LOT that expires may close one; null and empty when no quantity was
 * asked about or no day is known.
 */
public record ProjectedStockResponse(String itemId, String itemCode, String itemName, String unitCode, LocalDate today,
                                     BigDecimal available, List<Move> moves, List<Move> uncertain, LocalDate shortOn,
                                     BigDecimal quantity, LocalDate earliestShipOn, List<Window> shipWindows,
                                     List<String> uncountedWorkOrders) {

    /**
     * {@code kind} is {@code order}, {@code purchase}, {@code work_order} or {@code expiry} (a LOT's stock that is left when it
     * expires; {@code number} is the LOT's); {@code quantity} is below 0 when it leaves. {@code date} is the day it counts on and
     * {@code documentDate} the document's own: an order late or with no day counts today, and a LOT leaves the day after its
     * expiry date. {@code balance} is null on an uncertain one.
     */
    public record Move(String kind, String documentId, String number, String partnerName, LocalDate date, LocalDate documentDate,
                       BigDecimal quantity, BigDecimal balance) {
    }

    /** Both days are in it; {@code to} is null when nothing known ends it. */
    public record Window(LocalDate from, LocalDate to) {
    }
}
