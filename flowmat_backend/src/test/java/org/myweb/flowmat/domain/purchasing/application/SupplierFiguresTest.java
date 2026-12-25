package org.myweb.flowmat.domain.purchasing.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierPurchaseSummaryResponse.Credit;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierPurchaseSummaryResponse.Delivery;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierPurchaseSummaryResponse.Spend;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderDateChange;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReceipt;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReturn;

/** The cases of the Suppliers screen's own sums (supplierModel.test.ts), so that the server answers what the screen worked out. */
class SupplierFiguresTest {

    private static final LocalDate TODAY = LocalDate.of(2041, 9, 25);

    private final List<PurchaseOrder> orders = new ArrayList<>();
    private final List<PurchaseOrderLine> lines = new ArrayList<>();
    private final List<PurchaseReceipt> receipts = new ArrayList<>();
    private final List<PurchaseOrderDateChange> changes = new ArrayList<>();
    private final List<PurchaseReturn> returns = new ArrayList<>();
    private final Set<String> credited = new HashSet<>();

    @Test
    void deliveryIsCountedAgainstTheFirstAndTheLastDate() {
        order("a", "Mill Co", "received", "2041-09-15");
        receipt("a", "x", "1", "2041-09-10T09:00:00Z");
        // Moved from the 10th to the 15th, last in on the 13th in Seoul (the 12th in UTC): late to the first date only.
        order("b", "mill co", "received", "2041-09-15");
        receipt("b", "x", "1", "2041-09-09T01:00:00Z");
        receipt("b", "x", "1", "2041-09-12T23:30:00Z");
        moved("b", null, "2041-09-10", "2041-09-15");
        // A line's own date change is not the order's.
        order("c", "Salt Works", "received", "2041-09-11");
        receipt("c", "x", "1", "2041-09-12T23:30:00Z");
        moved("c", "l1", null, "2041-09-20");
        // Not counted: no date, closed, still ordered (but late now).
        order("d", "Salt Works", "received", null);
        receipt("d", "x", "1", "2041-09-12T23:30:00Z");
        order("e", "Salt Works", "closed", "2041-09-15");
        receipt("e", "x", "1", "2041-09-12T23:30:00Z");
        order("f", "Salt Works", "ordered", "2041-09-20");

        assertThat(figures("Asia/Seoul").delivery(TODAY, null)).containsExactly(new Delivery("Mill Co", 2, 1, 2, 0, 0, 0, 0, 0),
            new Delivery("Salt Works", 1, 0, 0, 1, 0, 0, 1, 2));
        // Late now is today's whatever the period.
        assertThat(figures("Asia/Seoul").delivery(TODAY, TODAY)).containsExactly(new Delivery("Salt Works", 0, 0, 0, 1, 0, 0, 0, 0));
    }

    @Test
    void aDateFirstGivenAfterOrderingIsTheFirstDate() {
        order("g", "Mill Co", "received", "2041-09-15");
        receipt("g", "x", "1", "2041-09-12T23:30:00Z");
        moved("g", null, null, "2041-09-11");
        moved("g", null, "2041-09-11", "2041-09-15");
        assertThat(figures("UTC").delivery(TODAY, null)).containsExactly(new Delivery("Mill Co", 1, 0, 1, 0, 0, 0, 0, 0));
    }

    @Test
    void linesCountAgainstTheirOwnDatesAndAPeriodByWhenOrdersCameIn() {
        // Due on the 10th, in on the 13th. Line 1 is due with the order (late), line 2 on its own 12th (on time).
        order("a", "Mill Co", "received", "2041-09-10");
        line("a", "l1", "1", null, null);
        line("a", "l2", "1", null, "2041-09-12");
        receipt("a", "l1", "1", "2041-09-13T09:00:00Z");
        receipt("a", "l2", "1", "2041-09-11T09:00:00Z");
        order("b", "Mill Co", "received", "2041-08-10");
        receipt("b", "x", "1", "2041-08-09T09:00:00Z");
        order("c", "Mill Co", "received", "2041-08-10");
        receipt("c", "x", "1", "2041-08-11T09:00:00Z");

        assertThat(figures("UTC").delivery(TODAY, null)).containsExactly(new Delivery("Mill Co", 3, 1, 1, 0, 2, 1, 2, 4));
        assertThat(figures("UTC").delivery(TODAY, LocalDate.of(2041, 9, 1))).containsExactly(new Delivery("Mill Co", 1, 0, 0, 0, 2, 1, 1, 3));
    }

    @Test
    void spendAddsWhatWasBoughtAtTheLinesPrices() {
        placed("a", "Mill Co", "received", "2041-09-10T09:00:00Z");
        line("a", "a1", "10", "1.25", null);
        line("a", "a2", "3", null, null);
        receipt("a", "a1", "10", "2041-09-11T09:00:00Z");
        receipt("a", "a2", "3", "2041-09-11T09:00:00Z");
        back("a", "r1", "a1", "2", false, "2041-09-12T09:00:00Z");
        placed("b", "mill co", "ordered", "2041-09-10T09:00:00Z");
        line("b", "b1", "4", "0.5", null);
        receipt("b", "b1", "1", "2041-09-11T09:00:00Z");
        placed("c", "Salt Works", "received", "2041-08-31T15:00:00Z");
        line("c", "c1", "1", "3", null);
        placed("d", "Gone Co", "cancelled", "2041-09-10T09:00:00Z");
        line("d", "d1", "1", "100", null);
        order("e", "Draft Co", "draft", null);
        line("e", "e1", "1", "100", null);

        assertThat(figures("UTC").spend(null)).usingRecursiveFieldByFieldElementComparator(BY_VALUE).containsExactly(
            new Spend("Mill Co", 2, new BigDecimal("14.5"), new BigDecimal("13"), new BigDecimal("2.5"), 1),
            new Spend("Salt Works", 1, new BigDecimal("3"), BigDecimal.ZERO, BigDecimal.ZERO, 0));
        assertThat(figures("UTC").spend(LocalDate.of(2041, 9, 1))).extracting(Spend::supplierName).containsExactly("Mill Co");
        // Placed on September 1 in Seoul.
        assertThat(figures("Asia/Seoul").spend(LocalDate.of(2041, 9, 1))).extracting(Spend::supplierName).containsExactly("Mill Co", "Salt Works");
    }

    /** Rounded at every addition, a hundred times 0.00004 would stay 0. */
    @Test
    void amountsAreRoundedOnceWhenEverythingIsAdded() {
        placed("a", "Mill Co", "received", "2041-09-10T09:00:00Z");
        for (int i = 0; i < 100; i++) {
            line("a", "l" + i, "0.0004", "0.1", null);
        }
        assertThat(figures("UTC").spend(null).get(0).ordered()).isEqualByComparingTo("0.0040");
    }

    @Test
    void creditIsDueForReturnsUntilItIsKept() {
        placed("a", "Mill Co", "received", "2041-09-01T09:00:00Z");
        line("a", "a1", "10", "2.5", null);
        line("a", "a2", "10", null, null);
        back("a", "r1", "a1", "4", false, "2041-09-05T10:00:00Z");
        back("a", "r2", "a2", "1", false, "2041-09-05T10:00:00Z");
        back("a", "r3", "a1", "2", false, "2041-09-05T10:00:00Z");
        credited.add("r3");
        placed("b", "mill co", "ordered", "2041-09-01T09:00:00Z");
        line("b", "b1", "3", "1", null);
        back("b", "r4", "b1", "3", true, "2041-09-05T10:00:00Z");
        placed("c", "Salt Works", "received", "2041-09-01T09:00:00Z");
        line("c", "c1", "1", "3", null);
        back("c", "r5", "c1", "1", false, "2041-09-05T10:00:00Z");

        assertThat(figures("UTC").credits()).usingRecursiveFieldByFieldElementComparator(BY_VALUE).containsExactly(
            new Credit("Mill Co", 2, new BigDecimal("10"), 1), new Credit("Salt Works", 1, new BigDecimal("3"), 0));
    }

    @Test
    void aClosedOrderOwesTheReplacementsItWillNotBringTheNewestFirst() {
        placed("a", "Mill Co", "closed", "2041-09-01T09:00:00Z");
        // Ten ordered and received, five sent back to be replaced, one of which came again: four are still to come.
        PurchaseOrderLine line = line("a", "a1", "10", "2", null);
        line.setReceivedQuantity(new BigDecimal("11"));
        line.setReplacementQuantity(new BigDecimal("5"));
        back("a", "older", "a1", "2", true, "2041-09-05T10:00:00Z");
        back("a", "newer", "a1", "3", true, "2041-09-06T10:00:00Z");
        // The newer three and one of the older two.
        assertThat(figures("UTC").credits()).usingRecursiveFieldByFieldElementComparator(BY_VALUE)
            .containsExactly(new Credit("Mill Co", 2, new BigDecimal("8"), 0));
        credited.add("newer");
        assertThat(figures("UTC").credits()).usingRecursiveFieldByFieldElementComparator(BY_VALUE)
            .containsExactly(new Credit("Mill Co", 1, new BigDecimal("2"), 0));
    }

    private static final org.assertj.core.api.recursive.comparison.RecursiveComparisonConfiguration BY_VALUE =
        org.assertj.core.api.recursive.comparison.RecursiveComparisonConfiguration.builder()
            .withComparatorForType(BigDecimal::compareTo, BigDecimal.class).build();

    private SupplierFigures figures(String zone) {
        return new SupplierFigures(orders, lines, receipts, changes, returns, credited, ZoneId.of(zone));
    }

    private PurchaseOrder order(String id, String supplier, String status, String expected) {
        PurchaseOrder order = new PurchaseOrder();
        order.setPurchaseOrderId(id);
        order.setSupplierName(supplier);
        order.setStatus(status);
        order.setExpectedDate(expected == null ? null : LocalDate.parse(expected));
        orders.add(order);
        return order;
    }

    private void placed(String id, String supplier, String status, String orderedAt) {
        order(id, supplier, status, null).setOrderedAt(OffsetDateTime.parse(orderedAt));
    }

    private PurchaseOrderLine line(String orderId, String id, String quantity, String price, String expected) {
        PurchaseOrderLine line = new PurchaseOrderLine();
        line.setPurchaseOrderId(orderId);
        line.setLineId(id);
        line.setItemId("item");
        line.setQuantity(new BigDecimal(quantity));
        line.setReceivedQuantity(BigDecimal.ZERO);
        line.setUnitPrice(price == null ? null : new BigDecimal(price));
        line.setExpectedDate(expected == null ? null : LocalDate.parse(expected));
        lines.add(line);
        return line;
    }

    private void receipt(String orderId, String lineId, String quantity, String at) {
        PurchaseReceipt receipt = new PurchaseReceipt();
        receipt.setPurchaseOrderId(orderId);
        receipt.setLineId(lineId);
        receipt.setQuantity(new BigDecimal(quantity));
        receipt.setReceivedAt(OffsetDateTime.parse(at));
        receipts.add(receipt);
    }

    private void moved(String orderId, String lineId, String from, String to) {
        PurchaseOrderDateChange change = new PurchaseOrderDateChange();
        change.setChangeId("change-" + changes.size());
        change.setPurchaseOrderId(orderId);
        change.setLineId(lineId);
        change.setPreviousDate(from == null ? null : LocalDate.parse(from));
        change.setExpectedDate(to == null ? null : LocalDate.parse(to));
        change.setChangedAt(OffsetDateTime.parse("2041-09-01T00:00:00Z").plusMinutes(changes.size()));
        changes.add(change);
    }

    private void back(String orderId, String id, String lineId, String quantity, boolean replacement, String at) {
        PurchaseReturn back = new PurchaseReturn();
        back.setReturnId(id);
        back.setPurchaseOrderId(orderId);
        back.setLineId(lineId);
        back.setQuantity(new BigDecimal(quantity));
        back.setReplacementYn(replacement ? "Y" : "N");
        back.setReturnedAt(OffsetDateTime.parse(at));
        returns.add(back);
    }
}
