package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Money a supplier gives back out of a payment (docs/architecture/adr/ADR-107-purchase-credit-notes.md decisions 9-10). */
class SupplierRefundIntegrationTest extends PurchaseCreditFixture {

    @Test
    void onlyMoneyOnNoInvoiceComesBack() throws Exception {
        receive(10, 1000);
        bill(today, null);
        JsonNode paid = ok(post("/supplier-payments"), payment("15000", "bank_transfer"));
        String payment = paid.path("paymentId").asText();

        call(post("/supplier-refunds"), refund(payment, "4001"), 409);
        Map<String, Object> body = refund(payment, "1000");
        JsonNode back = ok(post("/supplier-refunds"), body);
        assertEquals("SRF-0001", back.path("refundNumber").asText());
        assertEquals(back.path("refundId"), ok(post("/supplier-refunds"), body).path("refundId"));
        JsonNode after = ok(get("/supplier-payments/" + payment), null);
        assertDecimal("3000", after.path("unapplied"));
        assertDecimal("1000", after.path("refunded"));
        assertDecimal("3000", ok(get("/payables").param("projectId", project), null).get(0).path("unapplied"));
        assertDecimal("-3000", ok(get("/partner-ledger").param("projectId", project).param("partnerId", mill)
            .param("side", "payable"), null).path("closingBalance"));
        assertTrue(journal(today).contains("SRF-0001,supplier_refund"));
        call(post("/supplier-payments/" + payment + "/cancel"), because("Sent twice"), 409);

        // The rest, with no amount named; then nothing is left, nor open.
        Map<String, Object> rest = refund(payment, null);
        assertDecimal("3000", ok(post("/supplier-refunds"), rest).path("amount"));
        assertEquals(0, ok(get("/supplier-payments/search").param("projectId", project).param("open", "true"), null)
            .path("items").size());
        call(post("/supplier-refunds"), refund(payment, "1"), 409);

        ok(post("/supplier-refunds/" + back.path("refundId").asText() + "/cancel"), because("Not received"));
        assertDecimal("1000", ok(get("/supplier-payments/" + payment), null).path("unapplied"));
        assertEquals(1, ok(get("/supplier-payments/search").param("projectId", project).param("open", "true"), null)
            .path("items").size());

        assertEquals(403, statusAs(viewer(), post("/supplier-refunds"), refund(payment, "1")));
    }

    @Test
    void anOffsetAndAClosedMonthGiveNothingBack() throws Exception {
        String offset = ok(post("/supplier-payments"), payment("500", "offset")).path("paymentId").asText();
        call(post("/supplier-refunds"), refund(offset, "1"), 409);

        Map<String, Object> old = payment("500", "cash");
        old.put("paidOn", today.minusMonths(1).toString());
        String payment = ok(post("/supplier-payments"), old).path("paymentId").asText();
        Map<String, Object> early = refund(payment, "100");
        early.put("refundedOn", today.minusMonths(1).toString());
        JsonNode recorded = ok(post("/supplier-refunds"), early);
        ok(post("/period-closes"), Map.of("projectId", project, "throughMonth", YearMonth.from(today).minusMonths(1).toString(),
            "requestId", UUID.randomUUID().toString()));
        Map<String, Object> closed = refund(payment, "100");
        closed.put("refundedOn", today.minusMonths(1).toString());
        call(post("/supplier-refunds"), closed, 409);
        call(post("/supplier-refunds/" + recorded.path("refundId").asText() + "/cancel"), because("Wrong"), 409);
        ok(post("/supplier-refunds"), early);
        ok(post("/supplier-refunds"), refund(payment, "100"));
    }

    @Test
    void aBankDepositThatIsARecordedRefundIsNotAnAdvanceToo() throws Exception {
        String both = "Both " + UUID.randomUUID().toString().substring(0, 8);
        String partner = ok(post("/partners"), Map.of("projectId", project, "partnerName", both, "customer", true, "supplier", true))
            .path("partnerId").asText();
        Map<String, Object> paid = payment("700", "bank_transfer");
        paid.put("partnerId", partner);
        String payment = ok(post("/supplier-payments"), paid).path("paymentId").asText();
        ok(post("/supplier-refunds"), refund(payment, "700"));
        Map<String, Object> row = new HashMap<>(Map.of("receivedOn", today.toString(), "amount", "700", "depositor", both,
            "partnerId", partner));
        JsonNode result = ok(post("/customer-payments/bank-import"),
            Map.of("projectId", project, "dryRun", false, "rows", List.of(row))).path("rows").get(0);
        assertEquals("duplicate", result.path("status").asText(), result.toString());
        assertEquals("SRF-0001", result.path("duplicateOf").asText());
    }

    private Map<String, Object> refund(String payment, String amount) {
        Map<String, Object> body = new HashMap<>(Map.of("paymentId", payment, "refundedOn", today.toString(), "method", "bank_transfer",
            "reason", "Overpaid", "requestId", UUID.randomUUID().toString()));
        if (amount != null) body.put("amount", new BigDecimal(amount));
        return body;
    }
}
