package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;

/** Suppliers' credit notes off purchase invoices (docs/architecture/adr/ADR-107-purchase-credit-notes.md decisions 1-6). */
class PurchaseCreditNoteIntegrationTest extends PurchaseCreditFixture {

    @Test
    void theNoteThatTakesTheLastOfAnInvoiceTakesTheTaxThatRoundingLeft() throws Exception {
        receive(10, 101);
        JsonNode bought = bill(today, "S-1");
        assertDecimal("101", bought.path("taxAmount"));

        Map<String, Object> first = note(bought, "505");
        JsonNode one = ok(post("/purchase-credit-notes"), first);
        assertDecimal("50", one.path("taxAmount"));
        assertEquals("PCN-0001", one.path("creditNumber").asText());
        // A repeat records nothing more.
        assertEquals(one.path("creditNoteId"), ok(post("/purchase-credit-notes"), first).path("creditNoteId"));
        assertDecimal("556", invoice(bought).path("balance"));
        assertDecimal("555", invoice(bought).path("creditedAmount"));
        JsonNode lines = ok(get("/purchase-invoices/" + bought.path("invoiceId").asText() + "/credit-lines"), null);
        assertDecimal("505", lines.get(0).path("leftAmount"));

        // More than is left of the line; a total the supplier's paper does not say, explained by the rounding.
        call(post("/purchase-credit-notes"), note(bought, "506"), 409);
        Map<String, Object> wrongTotal = note(bought, "505");
        wrongTotal.put("supplierTotal", new BigDecimal("555"));
        assertTrue(call(post("/purchase-credit-notes"), wrongTotal, 409).asText().contains("rounding"));

        JsonNode two = ok(post("/purchase-credit-notes"), note(bought, "505"));
        assertDecimal("51", two.path("taxAmount"));
        assertDecimal("0", invoice(bought).path("balance"));

        // Cancelled and entered again in another order, the last one still takes what is left.
        ok(post(cancel(one)), because("Wrong amount"));
        ok(post(cancel(one)), because("Wrong amount"));
        assertDecimal("555", invoice(bought).path("balance"));
        assertDecimal("25", ok(post("/purchase-credit-notes"), note(bought, "252")).path("taxAmount"));
        assertDecimal("25", ok(post("/purchase-credit-notes"), note(bought, "253")).path("taxAmount"));
        assertDecimal("0", invoice(bought).path("balance"));
    }

    @Test
    void aCreditNoteShowsInWhatIsOwedTheLedgerAndTheJournal() throws Exception {
        receive(10, 1000);
        JsonNode bought = bill(today, "S-2");
        // The number is one of the supplier's documents, whichever kind.
        Map<String, Object> reused = note(bought, "3000");
        reused.put("supplierCreditNumber", "s-2");
        call(post("/purchase-credit-notes"), reused, 409);
        Map<String, Object> body = note(bought, "3000");
        body.put("supplierCreditNumber", "M-9");
        body.put("supplierTotal", new BigDecimal("3300"));
        ok(post("/purchase-credit-notes"), body);
        Map<String, Object> twice = note(bought, "1000");
        twice.put("supplierCreditNumber", "m-9");
        call(post("/purchase-credit-notes"), twice, 409);
        receive(1, 1000);
        call(post("/purchase-invoices"), Map.of("projectId", project, "partnerId", mill, "receiptIds",
            List.of(ok(get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", mill), null)
                .get(0).path("receiptId").asText()), "issueDate", today.toString(), "taxType", "taxable",
            "supplierInvoiceNumber", "M-9", "requestId", UUID.randomUUID().toString()), 409);

        assertDecimal("7700", invoice(bought).path("balance"));
        assertDecimal("7700", ok(get("/purchase-invoices/open").param("projectId", project), null).get(0).path("balance"));
        JsonNode owed = ok(get("/payables").param("projectId", project), null).get(0);
        assertDecimal("7700", owed.path("invoiced"));
        assertDecimal("7700", owed.path("balance"));
        JsonNode ledger = ok(get("/partner-ledger").param("projectId", project).param("partnerId", mill).param("side", "payable"), null);
        assertDecimal("7700", ledger.path("closingBalance"));
        String journal = journal(today);
        assertTrue(journal.contains("PCN-0001,purchase_credit"), journal);

        // A payment fills only what is left.
        JsonNode paid = ok(post("/supplier-payments"), payment("8000", "bank_transfer"));
        assertDecimal("7700", paid.path("allocated"));
        assertEquals(0, ok(get("/purchase-invoices/open").param("projectId", project), null).size());
        // The invoice stays while a credit note is on it.
        call(post("/purchase-invoices/" + bought.path("invoiceId").asText() + "/cancel"), because("Wrong"), 409);

        String viewer = viewer();
        assertEquals(403, statusAs(viewer, post("/purchase-credit-notes"), note(bought, "1")));
    }

    @Test
    void aPaidInvoiceIsReleasedAndReducedTogether() throws Exception {
        receive(10, 1000);
        JsonNode bought = bill(today, null);
        JsonNode paid = ok(post("/supplier-payments"), payment("11000", "bank_transfer"));
        Map<String, Object> body = note(bought, "2000");
        JsonNode preview = ok(post("/purchase-credit-notes/preview"),
            Map.of("invoiceId", body.get("invoiceId"), "lines", body.get("lines")));
        assertDecimal("2200", preview.path("shortfall"));
        assertDecimal("2200", preview.path("releases").get(0).path("amount"));
        call(post("/purchase-credit-notes"), body, 409);
        body.put("releases", List.of(Map.of("paymentId", paid.path("paymentId").asText(), "amount", 2200)));
        ok(post("/purchase-credit-notes"), body);
        assertDecimal("0", invoice(bought).path("balance"));
        assertDecimal("2200", ok(get("/supplier-payments/" + paid.path("paymentId").asText()), null).path("unapplied"));
    }

    @Test
    void receiptsOfAnInvoiceTakenOffInFullCanBeBilledAgain() throws Exception {
        receive(10, 1000);
        JsonNode bought = bill(today, "S-4");
        Map<String, Object> part = note(bought, "9999");
        part.put("freeReceipts", true);
        call(post("/purchase-credit-notes"), part, 400);
        Map<String, Object> whole = note(bought, "10000");
        whole.put("freeReceipts", true);
        JsonNode reduced = ok(post("/purchase-credit-notes"), whole);
        assertDecimal("0", invoice(bought).path("balance"));

        JsonNode again = bill(today, "S-4-B");
        // While the receipts are on the new invoice the credit note stays.
        call(post(cancel(reduced)), because("Not so"), 409);
        ok(post("/purchase-invoices/" + again.path("invoiceId").asText() + "/cancel"), because("Not so"));
        ok(post(cancel(reduced)), because("Not so"));
        assertDecimal("11000", invoice(bought).path("balance"));
        assertEquals(0, ok(get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", mill), null).size());
    }

    @Test
    void anEarlierPartStaysWhileTheNoteThatFreedTheReceiptsStands() throws Exception {
        receive(10, 1000);
        JsonNode bought = bill(today, null);
        JsonNode part = ok(post("/purchase-credit-notes"), note(bought, "4000"));
        Map<String, Object> rest = note(bought, "6000");
        rest.put("freeReceipts", true);
        JsonNode last = ok(post("/purchase-credit-notes"), rest);
        bill(today, null);

        // Cancelling the part would owe 4,400 on the first invoice for receipts that are on the new one.
        assertTrue(call(post(cancel(part)), because("Wrong"), 409).asText().contains("PCN-0002"));
        assertDecimal("0", invoice(bought).path("balance"));
        call(post(cancel(last)), because("Wrong"), 409);
    }

    @Test
    void theMonthAfterACreditNoteCountsItAsBoughtLess() throws Exception {
        receive(10, 1000);
        JsonNode bought = bill(today.minusMonths(1), null);
        ok(post("/purchase-credit-notes"), note(bought, "3000"));
        JsonNode cancelled = ok(post("/purchase-credit-notes"), note(bought, "1000"));
        ok(post(cancel(cancelled)), because("Wrong"));

        JsonNode totals = ok(get("/purchase-invoices/supply-totals").param("projectId", project)
            .param("from", today.minusMonths(1).withDayOfMonth(1).toString()).param("to", today.toString()), null);
        assertDecimal("10000", totals.path("months").get(0).path("supplyAmount"));
        assertDecimal("-3000", totals.path("months").get(1).path("supplyAmount"));
        assertDecimal("7000", totals.path("supplyAmount"));
        assertDecimal("0", ok(get("/purchase-invoices/supply-totals").param("projectId", project).param("partnerId", "nobody")
            .param("from", today.minusMonths(1).toString()).param("to", today.toString()), null).path("supplyAmount"));
    }

    @Test
    void aClosedMonthTakesNeitherACreditNoteNorItsCancellation() throws Exception {
        String lastMonth = YearMonth.from(today).minusMonths(1).toString();
        receive(10, 1000);
        JsonNode bought = bill(today.minusMonths(1), null);
        Map<String, Object> old = note(bought, "1000");
        old.put("issueDate", today.minusMonths(1).toString());
        JsonNode recorded = ok(post("/purchase-credit-notes"), old);
        JsonNode preview = ok(get("/period-closes/preview").param("projectId", project).param("throughMonth", lastMonth), null);
        assertDecimal("1100", preview.path("purchaseCreditNotes").path("total"));
        ok(post("/period-closes"), Map.of("projectId", project, "throughMonth", lastMonth, "requestId", UUID.randomUUID().toString()));

        ok(post("/purchase-credit-notes"), old);
        Map<String, Object> another = note(bought, "1000");
        another.put("issueDate", today.minusMonths(1).toString());
        call(post("/purchase-credit-notes"), another, 409);
        call(post(cancel(recorded)), because("Wrong"), 409);
        // Dated in the open month it is taken off the closed month's invoice.
        ok(post("/purchase-credit-notes"), note(bought, "1000"));
        assertDecimal("8800", invoice(bought).path("balance"));
    }

    @Test
    void twoAtOnceTakeNoMoreThanIsThere() throws Exception {
        receive(10, 1000);
        JsonNode bought = bill(today, null);
        List<CompletableFuture<Integer>> both = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            Map<String, Object> body = note(bought, "6000");
            both.add(CompletableFuture.supplyAsync(() -> {
                try {
                    return statusAs(DEMO_OWNER, post("/purchase-credit-notes"), body);
                } catch (Exception failed) {
                    throw new IllegalStateException(failed);
                }
            }));
        }
        assertEquals(List.of(200, 409), both.stream().map(CompletableFuture::join).sorted().toList());
        assertDecimal("4400", invoice(bought).path("balance"));
    }

    private static String cancel(JsonNode note) {
        return "/purchase-credit-notes/" + note.path("creditNoteId").asText() + "/cancel";
    }
}
