package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * What the project's open work orders (draft, approved or started) will still take of an item and still make of it, for its
 * projected stock (docs/architecture/adr/ADR-114-projected-stock.md). The module that makes things implements it, as with
 * {@link OrderProduction}; with no implementation nothing is taken or made. No access check.
 */
public interface WorkOrderStockSource {

    /** {@code today} is the project's calendar day: a work order with no day, or one gone by, needs its materials today. */
    ItemWork itemWork(String projectId, String itemId, LocalDate today);

    /** {@code unreadable} are the numbers of open work orders whose materials cannot be worked out, whatever item they need. */
    record ItemWork(List<Need> needs, List<Output> outputs, List<String> unreadable) {
        public static final ItemWork NONE = new ItemWork(List.of(), List.of(), List.of());
    }

    /**
     * {@code quantity}, in the item's unit, is not put in yet and not covered by stock allocated to the work order that is still
     * good on {@code neededOn}. {@code plannedOn} is the work order's own start day, null when it has none.
     */
    record Need(String workOrderId, String workOrderNumber, String workOrderTitle, LocalDate neededOn, LocalDate plannedOn,
                BigDecimal quantity) {
    }

    /** {@code orderLineId} is the sales order line it is made for, null for none; {@code quantity} is what is not made yet. */
    record Output(String workOrderId, String workOrderNumber, String workOrderTitle, LocalDate plannedEndOn, String orderLineId,
                  BigDecimal quantity) {
    }
}
