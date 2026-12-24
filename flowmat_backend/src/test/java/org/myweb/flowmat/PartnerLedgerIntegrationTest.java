package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * A partner's account (docs/architecture/adr/ADR-099-partner-ledger.md), with made-up partners: every kind of document, the
 * balance against the aging to the won, periods that join, and a cancellation that leaves earlier periods as they were.
 */
@AutoConfigureMockMvc
class PartnerLedgerIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private ProjectCalendarQuery calendar;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void theCustomersAccountAddsUpToWhatTheAgingSays() throws Exception {
        String tag = tag();
        String project = ok(post("/projects"), Map.of("projectName", "Ledger " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        LocalDate today = calendar.today(project);
        ok(put("/billing-profiles/" + project), Map.of("companyName", "Mill Works " + tag, "businessNumber", "123-45-67891"));
        String bakery = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true,
            "businessNumber", "220-81-62517")).path("partnerId").asText();
        String bread = ok(post("/items"), Map.of("projectId", project, "itemCode", "LG-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N")).path("itemId").asText();
        String shelf = ok(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 30, "location", "FG"))
            .path("inventoryId").asText();
        // 8,800 billed forty days ago.
        JsonNode invoice = bill(project, bakery, bread, shelf, today.minusDays(40));
        String invoiceId = invoice.path("invoiceId").asText();
        // 5,000 received; 20 days ago a second payment of 7,000 that is cancelled later.
        money(project, bakery, today.minusDays(30), "5000");
        String wrong = money(project, bakery, today.minusDays(20), "7000").path("paymentId").asText();
        JsonNode before = ledger(project, bakery, "receivable", null, today.minusDays(1));

        ok(post("/customer-payments/" + wrong + "/cancel"), Map.of("reason", "Entered twice"));
        // Cancelling leaves what an earlier period came to.
        JsonNode after = ledger(project, bakery, "receivable", null, today.minusDays(1));
        assertEquals(before.path("closingBalance").decimalValue(), after.path("closingBalance").decimalValue());
        assertEquals(before.path("entries").size(), after.path("entries").size());

        // A price reduction, part written off and the write-off taken back, money over the balance and part of it refunded.
        JsonNode line = ok(get("/sales-invoices/" + invoiceId + "/allowance-lines"), null).get(0);
        ok(post("/sales-credit-notes"), Map.of("invoiceId", invoiceId, "issueDate", today.toString(), "reason", "Dented",
            "allowances", List.of(Map.of("invoiceLineId", line.path("invoiceLineId").asText(), "supplyAmount", new BigDecimal("1000"))),
            "requestId", UUID.randomUUID().toString()));
        String writeOff = ok(post("/sales-write-offs"), Map.of("invoiceId", invoiceId, "amount", new BigDecimal("500"),
            "writtenOffOn", today.toString(), "reason", "Gone", "requestId", UUID.randomUUID().toString())).path("writeOffId").asText();
        ok(post("/sales-write-offs/" + writeOff + "/cancel"), Map.of("reason", "Found"));
        ok(post("/sales-write-offs"), Map.of("invoiceId", invoiceId, "amount", new BigDecimal("200"),
            "writtenOffOn", today.toString(), "reason", "Short", "requestId", UUID.randomUUID().toString()));
        String over = money(project, bakery, today, "6000").path("paymentId").asText();
        ok(post("/customer-refunds"), Map.of("paymentId", over, "amount", new BigDecimal("1000"), "refundedOn", today.toString(),
            "method", "bank_transfer", "reason", "Overpaid", "requestId", UUID.randomUUID().toString()));

        JsonNode all = ledger(project, bakery, "receivable", null, null);
        assertEquals(List.of("invoice", "payment", "payment", "payment cancelled", "credit_note", "write_off",
            "write_off cancelled", "write_off", "payment", "refund"), kinds(all));
        // 8,800 - 5,000 - 1,100 - 200 - 6,000 + 1,000.
        assertMoney("-2500", all.path("closingBalance"));
        assertRunning(all);
        JsonNode aging = row(get("/receivables").param("projectId", project), bakery);
        JsonNode current = all.path("current");
        assertMoney("-2500", current.path("balance"));
        assertEquals(0, aging.path("balance").decimalValue().compareTo(current.path("invoiceBalance").decimalValue()), aging.toString());
        assertEquals(0, aging.path("unapplied").decimalValue().compareTo(current.path("unapplied").decimalValue()), aging.toString());
        assertEquals(0, current.path("balance").decimalValue().compareTo(
            aging.path("balance").decimalValue().subtract(aging.path("unapplied").decimalValue())), aging.toString());

        // Two periods that join: the first one's closing is the second one's opening, and each adds up.
        JsonNode first = ledger(project, bakery, "receivable", today.minusDays(40), today.minusDays(21));
        JsonNode second = ledger(project, bakery, "receivable", today.minusDays(20), today);
        assertMoney("0", first.path("openingBalance"));
        assertMoney("3800", first.path("closingBalance"));
        assertEquals(first.path("closingBalance").decimalValue(), second.path("openingBalance").decimalValue());
        assertMoney("-2500", second.path("closingBalance"));
        assertRunning(second);
    }

    @Test
    void theSuppliersAccountAddsUpToWhatTheAgingSays() throws Exception {
        String tag = tag();
        String project = ok(post("/projects"), Map.of("projectName", "Owed " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        LocalDate today = calendar.today(project);
        String millName = "Mill Co " + tag;
        String mill = ok(post("/partners"), Map.of("projectId", project, "partnerName", millName, "customer", false,
            "supplier", true)).path("partnerId").asText();
        String flour = ok(post("/items"), Map.of("projectId", project, "itemCode", "LG-FLOUR-" + tag, "itemName", "flour",
            "itemType", "raw_material", "unitId", "unit_kg")).path("itemId").asText();
        // 10 at 1,000 received, 4 returned and credited 4,000; the invoice is for what came.
        JsonNode draft = ok(post("/purchase-orders"), Map.of("projectId", project, "supplierName", millName,
            "lines", List.of(Map.of("itemId", flour, "quantity", 10, "unitPrice", 1000))));
        String path = "/purchase-orders/" + draft.path("purchaseOrderId").asText();
        String line = ok(post(path + "/order"), null).path("lines").get(0).path("lineId").asText();
        String stock = ok(post(path + "/receipts"), Map.of("requestId", UUID.randomUUID().toString(),
            "lines", List.of(Map.of("lineId", line, "quantity", 10, "location", "RM")))).path("receipts").get(0).path("inventoryId").asText();
        String returned = ok(post(path + "/returns"), Map.of("requestId", UUID.randomUUID().toString(), "lineId", line,
            "inventoryId", stock, "quantity", 4, "reason", "Wet", "replacement", false)).path("returns").get(0).path("returnId").asText();
        ok(post(path + "/returns/" + returned + "/credit"), Map.of("amount", new BigDecimal("4000"), "creditNote", "SUP-1"));
        String receipt = ok(get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", mill), null)
            .get(0).path("receiptId").asText();
        JsonNode bought = ok(post("/purchase-invoices"), Map.of("projectId", project, "partnerId", mill, "receiptIds",
            List.of(receipt), "issueDate", today.minusDays(10).toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()));
        BigDecimal total = bought.path("totalAmount").decimalValue();

        // The unused credit is shown, and is in no balance.
        JsonNode open = ledger(project, mill, "payable", null, null);
        assertEquals(0, total.compareTo(open.path("closingBalance").decimalValue()), open.toString());
        assertMoney("4000", open.path("current").path("unusedReturnCredit"));

        pay(project, mill, today.minusDays(5), "1000", "bank_transfer", null);
        String cancelled = pay(project, mill, today.minusDays(5), "700", "cash", null).path("paymentId").asText();
        ok(post("/supplier-payments/" + cancelled + "/cancel"), Map.of("reason", "Twice"));
        pay(project, mill, today, "4000", "offset", returned);
        // Paid ahead of the invoices.
        pay(project, mill, today, "20000", "bank_transfer", null);

        JsonNode all = ledger(project, mill, "payable", null, null);
        assertEquals(List.of("purchase_invoice", "supplier_payment", "supplier_payment", "supplier_payment cancelled", "offset",
            "supplier_payment"), kinds(all));
        assertRunning(all);
        BigDecimal expected = total.subtract(new BigDecimal("25000"));
        assertEquals(0, expected.compareTo(all.path("closingBalance").decimalValue()), all.toString());
        JsonNode aging = row(get("/payables").param("projectId", project), mill);
        assertEquals(0, expected.compareTo(aging.path("balance").decimalValue().subtract(aging.path("unapplied").decimalValue())),
            aging.toString());
        assertMoney("0", all.path("current").path("unusedReturnCredit"));
    }

    @Test
    void anotherProjectsPartnerAndAnOutsiderGetNothing() throws Exception {
        String tag = tag();
        String mine = ok(post("/projects"), Map.of("projectName", "Mine " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        String theirs = ok(post("/projects"), Map.of("projectName", "Theirs " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        String partner = ok(post("/partners"), Map.of("projectId", theirs, "partnerName", "Elsewhere " + tag, "customer", true))
            .path("partnerId").asText();
        assertEquals(404, status(get("/partner-ledger").param("projectId", mine).param("partnerId", partner)
            .param("side", "receivable"), DEMO_OWNER));
        String outsider = ProjectSweepIds.user(jdbc, "ledger-" + tag);
        assertEquals(403, status(get("/partner-ledger").param("projectId", theirs).param("partnerId", partner)
            .param("side", "receivable"), outsider));
        assertEquals(400, status(get("/partner-ledger").param("projectId", theirs).param("partnerId", partner)
            .param("side", "both"), DEMO_OWNER));
        assertEquals(400, status(get("/partner-ledger").param("projectId", theirs).param("partnerId", partner)
            .param("side", "payable").param("from", "2041-02-01").param("to", "2041-01-01"), DEMO_OWNER));
    }

    private JsonNode bill(String project, String customer, String item, String inventory, LocalDate on) throws Exception {
        JsonNode order = ok(post("/sales-orders"), Map.of("projectId", project, "partnerId", customer, "orderDate", on.toString(),
            "lines", List.of(Map.of("itemId", item, "quantity", 8, "unitPrice", 1000))));
        String orderId = order.path("salesOrderId").asText();
        ok(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0));
        JsonNode shipment = ok(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", on.toString(),
            "requestId", "lg-" + UUID.randomUUID(), "lines", List.of(Map.of(
                "orderLineId", order.path("lines").get(0).path("lineId").asText(), "inventoryId", inventory, "quantity", 8))));
        return ok(post("/sales-invoices"), Map.of("projectId", project, "partnerId", customer,
            "shipmentIds", List.of(shipment.path("shipmentId").asText()), "issueDate", on.toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()));
    }

    private JsonNode money(String project, String customer, LocalDate on, String amount) throws Exception {
        return ok(post("/customer-payments"), Map.of("projectId", project, "partnerId", customer, "receivedOn", on.toString(),
            "amount", new BigDecimal(amount), "method", "bank_transfer", "requestId", UUID.randomUUID().toString()));
    }

    private JsonNode pay(String project, String supplier, LocalDate on, String amount, String method, String credit) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", supplier, "paidOn", on.toString(),
            "amount", new BigDecimal(amount), "method", method, "requestId", UUID.randomUUID().toString()));
        if (credit != null) body.put("credits", List.of(Map.of("returnId", credit)));
        return ok(post("/supplier-payments"), body);
    }

    private JsonNode ledger(String project, String partner, String side, LocalDate from, LocalDate to) throws Exception {
        MockHttpServletRequestBuilder request = get("/partner-ledger").param("projectId", project).param("partnerId", partner)
            .param("side", side);
        if (from != null) request.param("from", from.toString());
        if (to != null) request.param("to", to.toString());
        return ok(request, null);
    }

    private JsonNode row(MockHttpServletRequestBuilder request, String partner) throws Exception {
        for (JsonNode one : ok(request, null)) {
            if (one.path("partnerId").asText().equals(partner)) return one;
        }
        throw new AssertionError("no row for the partner");
    }

    private static List<String> kinds(JsonNode ledger) {
        List<String> found = new ArrayList<>();
        ledger.path("entries").forEach(one -> found.add(one.path("kind").asText()
            + (one.path("cancellation").asBoolean() ? " cancelled" : "")));
        return found;
    }

    /** Opening plus each entry is that entry's balance, and the last is the closing. */
    private static void assertRunning(JsonNode ledger) {
        BigDecimal balance = ledger.path("openingBalance").decimalValue();
        for (JsonNode one : ledger.path("entries")) {
            balance = balance.add(one.path("increase").decimalValue()).subtract(one.path("decrease").decimalValue());
            assertEquals(0, balance.compareTo(one.path("balance").decimalValue()), one.toString());
        }
        assertEquals(0, balance.compareTo(ledger.path("closingBalance").decimalValue()), ledger.toString());
    }

    private static String tag() {
        return UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    }

    private static void assertMoney(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
    }

    private int status(MockHttpServletRequestBuilder request, String user) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(user))).andReturn()
            .getResponse().getStatus();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(200, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
