package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * Receipts with no invoice as they stood at the end of a past day (docs/architecture/adr/ADR-101-unbilled-receipts.md). What the
 * server stamps with now is moved into the past in the database, as if it had happened then.
 */
class UnbilledAsOfIntegrationTest extends PurchaseCreditFixture {

    private LocalDate monthEnd() {
        return today.withDayOfMonth(1).minusDays(1);
    }

    @Test
    void anInvoiceCountsFromTheDayItIsDated() throws Exception {
        receive(10, 100);
        received(monthEnd().minusDays(5));
        assertWaiting(monthEnd().minusDays(6), 0);
        assertWaiting(monthEnd(), 1);

        JsonNode later = bill(today, null);
        assertWaiting(monthEnd(), 1);
        assertWaiting(today, 0);
        ok(post("/purchase-invoices/" + later.path("invoiceId").asText() + "/cancel"), because("Wrong date"));

        // Entered today, dated the month end: billed at the month end.
        bill(monthEnd(), null);
        assertWaiting(monthEnd(), 0);
        assertWaiting(monthEnd().minusDays(1), 1);
    }

    @Test
    void aCancelledInvoiceStandsUntilTheDayItWasCancelled() throws Exception {
        receive(10, 100);
        received(monthEnd().minusDays(5));
        JsonNode invoice = bill(monthEnd().minusDays(1), null);
        ok(post("/purchase-invoices/" + invoice.path("invoiceId").asText() + "/cancel"), because("Wrong"));
        assertWaiting(monthEnd(), 0);
        assertWaiting(today, 1);
    }

    @Test
    void receiptsACreditNoteLetGoWaitFromItsDate() throws Exception {
        receive(10, 100);
        received(monthEnd().minusDays(5));
        JsonNode invoice = bill(monthEnd().minusDays(2), null);
        Map<String, Object> whole = note(invoice, "1000");
        whole.put("freeReceipts", true);
        JsonNode reduced = ok(post("/purchase-credit-notes"), whole);
        assertWaiting(monthEnd(), 0);
        assertWaiting(today, 1);
        ok(post("/purchase-credit-notes/" + reduced.path("creditNoteId").asText() + "/cancel"), because("Wrong"));
        assertWaiting(today, 0);
    }

    @Test
    void whatHappenedAfterTheDayIsNotInIt() throws Exception {
        Received order = receive(10, 100);
        received(monthEnd().minusDays(5));
        // The order was full; all of it goes back to be replaced, which opens the order again and forgets when it ended.
        giveBack(order, 10, true);
        assertWaiting(monthEnd(), 1);
        assertEquals(0, asOf(monthEnd()).get(0).path("receipts").get(0).path("returnedOnLine").decimalValue().signum());

        Received gone = receive(10, 100);
        jdbc.update("update purchase_receipt set received_at = ? where line_id = ?", at(monthEnd().minusDays(5)), gone.lineId());
        String returned = giveBack(gone, 10, false);
        // Gone back now: nothing is waited for on that line today, but it was at the month end.
        assertWaiting(monthEnd(), 2);
        assertWaiting(today, 1);
        jdbc.update("update purchase_return set returned_at = ? where return_id = ?", at(monthEnd().minusDays(3)), returned);
        assertWaiting(monthEnd(), 1);
        // A credit keeps the line waited for from the day it was entered.
        ok(post(gone.path() + "/returns/" + returned + "/credit"), Map.of("amount", new BigDecimal("1100")));
        assertWaiting(today, 2);
        assertWaiting(monthEnd(), 1);

        String receipt = ok(get("/purchase-invoices/unbilled").param("projectId", project), null).get(0).path("receipts").get(0)
            .path("receiptId").asText();
        ok(post("/purchase-invoices/unbilled/" + receipt + "/close"),
            Map.of("projectId", project, "reason", "Free sample", "requestId", UUID.randomUUID().toString()));
        assertWaiting(today, 1);
        assertWaiting(monthEnd(), 1);
    }

    @Test
    void anOrderAPersonClosedDiffersFromTheDayItWasClosed() throws Exception {
        JsonNode order = ok(post("/purchase-orders"), Map.of("projectId", project, "supplierName", millName,
            "lines", List.of(Map.of("itemId", flour, "quantity", 10, "unitPrice", 100))));
        String path = "/purchase-orders/" + order.path("purchaseOrderId").asText();
        ok(post(path + "/order"), null);
        String line = order.path("lines").get(0).path("lineId").asText();
        String stock = ok(post(path + "/receipts"), Map.of("requestId", UUID.randomUUID().toString(),
            "lines", List.of(Map.of("lineId", line, "quantity", 4, "location", "R1"))))
            .path("receipts").get(0).path("inventoryId").asText();
        received(monthEnd().minusDays(10));
        String returned = giveBack(new Received(path, line, stock), 4, true);
        jdbc.update("update purchase_return set returned_at = ? where return_id = ?", at(monthEnd().minusDays(8)), returned);
        // Waiting for the replacement, so the first delivery is still to be billed.
        assertWaiting(monthEnd(), 1);
        ok(post(path + "/close"), because("No replacement"));
        jdbc.update("update purchase_order set ended_at = ? where project_id = ?", at(monthEnd().minusDays(2)), project);
        assertWaiting(monthEnd().minusDays(3), 1);
        assertWaiting(monthEnd().minusDays(2), 0);
    }

    @Test
    void aClosingUndoneByALaterDatedInvoiceHoldsUntilThatDate() throws Exception {
        receive(10, 100);
        received(monthEnd().minusDays(5));
        String receipt = ok(get("/purchase-invoices/unbilled").param("projectId", project), null).get(0).path("receipts").get(0)
            .path("receiptId").asText();
        ok(post("/purchase-invoices/unbilled/" + receipt + "/close"),
            Map.of("projectId", project, "reason", "Free", "requestId", UUID.randomUUID().toString()));
        jdbc.update("update unbilled_receipt_close set acted_at = ? where project_id = ?", at(monthEnd().minusDays(3)), project);
        assertWaiting(monthEnd().minusDays(4), 1);
        assertWaiting(monthEnd().minusDays(3), 0);

        bill(today, null);
        // The reopening the invoice wrote is as old as the invoice, not as old as its entry.
        assertWaiting(monthEnd(), 0);
        assertWaiting(today, 0);
    }

    @Test
    void aClosedMonthKeepsItsFigureAndTheListIsExportedWhole() throws Exception {
        receive(10, 100);
        received(monthEnd().minusDays(5));
        String before = asOf(monthEnd()).toString();
        JsonNode preview = ok(get("/period-closes/preview").param("projectId", project)
            .param("throughMonth", YearMonth.from(monthEnd()).toString()), null);
        assertEquals(1, preview.path("unbilledReceipts").asInt());
        ok(post("/period-closes"), Map.of("projectId", project, "throughMonth", YearMonth.from(monthEnd()).toString(),
            "requestId", UUID.randomUUID().toString()));

        receive(3, 100);
        bill(today, null);
        assertEquals(before, asOf(monthEnd()).toString());

        var response = mvc.perform(get("/purchase-invoices/unbilled/export").param("projectId", project)
            .param("asOf", monthEnd().toString()).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER)))
            .andReturn().getResponse();
        assertEquals(200, response.getStatus());
        List<String> lines = response.getContentAsString(StandardCharsets.UTF_8).strip().lines().toList();
        assertEquals(2, lines.size(), lines.toString());
        assertTrue(lines.get(1).startsWith(millName + ",PO-0001,1,") && lines.get(1).endsWith(",10,ea,100,1000"), lines.get(1));
    }

    @Test
    void todayIsTheListItselfAndAFutureDayOrAStrangerIsRefused() throws Exception {
        receive(10, 100);
        assertEquals(ok(get("/purchase-invoices/unbilled").param("projectId", project), null), asOf(today));
        call(get("/purchase-invoices/unbilled").param("projectId", project).param("asOf", today.plusDays(1).toString()), null, 400);
        String stranger = ProjectSweepIds.user(jdbc, UUID.randomUUID().toString());
        assertEquals(403, mvc.perform(get("/purchase-invoices/unbilled").param("projectId", project).param("asOf", today.toString())
            .header("Authorization", "Bearer " + jwt.generateAccessToken(stranger))).andReturn().getResponse().getStatus());
    }

    private String giveBack(Received order, int quantity, boolean replacement) throws Exception {
        return ok(post(order.path() + "/returns"), Map.of("requestId", UUID.randomUUID().toString(), "lineId", order.lineId(),
            "inventoryId", order.stockId(), "quantity", quantity, "reason", "Wet bags", "replacement", replacement))
            .path("returns").get(0).path("returnId").asText();
    }

    private void received(LocalDate day) {
        jdbc.update("update purchase_receipt set received_at = ? where purchase_order_id in "
            + "(select purchase_order_id from purchase_order where project_id = ?)", at(day), project);
    }

    private Timestamp at(LocalDate day) {
        return Timestamp.from(day.atTime(12, 0).atZone(calendar.zone(project)).toInstant());
    }

    private JsonNode asOf(LocalDate day) throws Exception {
        return ok(get("/purchase-invoices/unbilled").param("projectId", project).param("asOf", day.toString()), null);
    }

    private void assertWaiting(LocalDate day, int receipts) throws Exception {
        int found = 0;
        for (JsonNode supplier : asOf(day)) {
            found += supplier.path("receiptCount").asInt();
        }
        assertEquals(receipts, found, "waiting at the end of " + day);
    }
}
