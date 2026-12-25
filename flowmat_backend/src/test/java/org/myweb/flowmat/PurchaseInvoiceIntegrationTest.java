package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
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
 * Purchase invoices from receipts and payments to suppliers (docs/architecture/adr/ADR-058-purchase-invoices.md), in a project of
 * its own: receipts at their order lines' prices in whole won, the supplier's number once, the supplier's total checked, payments
 * filling the invoices that fall due first, an offset settling the rest, and what is owed always equal to recorded totals less live
 * allocations.
 */
@AutoConfigureMockMvc
class PurchaseInvoiceIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void receiptsBecomeAPurchaseInvoiceThatPaymentsSettle() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Purchases " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        Map<String, Object> millBody = new HashMap<>(Map.of("projectId", project, "partnerName", "Mill Co " + tag, "customer", false,
            "supplier", true, "businessNumber", "220-81-62517"));
        millBody.put("paymentTermsDays", 30);
        String mill = call(DEMO_OWNER, post("/partners"), millBody, 200).path("partnerId").asText();
        String oat = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Oat Co " + tag, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        String bakery = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true),
            200).path("partnerId").asText();
        String flour = item(project, "PI-FLOUR-" + tag);
        String sugar = item(project, "PI-SUGAR-" + tag);

        // Flour 12 at 1,234.5 arrives as 4, 6 and 2; sugar comes on an order with no price.
        JsonNode flourOrder = order(project, "Mill Co " + tag, flour, "12", new BigDecimal("1234.5"));
        String flourLine = flourOrder.path("lines").get(0).path("lineId").asText();
        receive(flourOrder, flourLine, "4");
        receive(flourOrder, flourLine, "6");
        JsonNode sugarOrder = order(project, "Mill Co " + tag, sugar, "3", null);
        receive(sugarOrder, sugarOrder.path("lines").get(0).path("lineId").asText(), "3");

        JsonNode candidates = candidates(project, mill);
        assertEquals(3, candidates.size());
        String r1 = candidates.get(0).path("receiptId").asText();
        String r2 = candidates.get(1).path("receiptId").asText();
        String unpriced = candidates.get(2).path("receiptId").asText();
        assertEquals(0, new BigDecimal("4938").compareTo(candidates.get(0).path("supplyAmount").decimalValue()));
        assertEquals(0, new BigDecimal("7407").compareTo(candidates.get(1).path("supplyAmount").decimalValue()));
        assertTrue(candidates.get(2).path("supplyAmount").isNull());
        call(DEMO_OWNER, get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", bakery), null, 400);

        // Refused: another supplier's receipt, one with no price, a tax type that is none, a total that is not the receipts', a viewer.
        call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, oat, List.of(r1), today, null, null), 400);
        call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, mill, List.of(r1, unpriced), today, null, null), 400);
        Map<String, Object> vat = invoice(project, mill, List.of(r1), today, null, null);
        vat.put("taxType", "vat");
        call(DEMO_OWNER, post("/purchase-invoices"), vat, 400);
        call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, mill, List.of(r1, r2), today, "T-1", "13580"), 409);
        String viewer = member(project);
        call(viewer, post("/purchase-invoices"), invoice(project, mill, List.of(r1, r2), today, "T-1", null), 403);

        // Recorded: 4,938 + 7,407 = 12,345 supply, 1,234 tax, due in Mill Co's 30 days; a repeat is the same one.
        Map<String, Object> first = invoice(project, mill, List.of(r2, r1), today, "T-1", "13579");
        JsonNode pin1 = call(DEMO_OWNER, post("/purchase-invoices"), first, 200);
        assertEquals("PIN-0001", pin1.path("invoiceNumber").asText());
        assertEquals(0, new BigDecimal("12345").compareTo(pin1.path("supplyAmount").decimalValue()));
        assertEquals(0, new BigDecimal("1234").compareTo(pin1.path("taxAmount").decimalValue()));
        assertEquals(0, new BigDecimal("13579").compareTo(pin1.path("balance").decimalValue()));
        assertEquals(today.plusDays(30).toString(), pin1.path("dueDate").asText());
        assertEquals("220-81-62517", pin1.path("partnerBusinessNumber").asText());
        assertEquals(r1, pin1.path("lines").get(0).path("receiptId").asText());
        assertEquals(pin1.path("invoiceId").asText(), call(DEMO_OWNER, post("/purchase-invoices"), first, 200).path("invoiceId").asText());
        call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, mill, List.of(r1), today, null, null), 409);

        // The last 2 of flour: the supplier's number is once per supplier, ignoring case.
        receive(flourOrder, flourLine, "2");
        String r4 = null;
        for (JsonNode one : candidates(project, mill)) {
            if (!one.path("supplyAmount").isNull()) r4 = one.path("receiptId").asText();
        }
        call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, mill, List.of(r4), today, "t-1", null), 409);
        JsonNode pin2 = call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, mill, List.of(r4), today, "T-2", null), 200);
        assertEquals(0, new BigDecimal("2715").compareTo(pin2.path("totalAmount").decimalValue()));
        assertEquals(1, candidates(project, mill).size());

        // 10,000 paid fills PIN-0001 first; 6,294 owed, 15 days late on day 45.
        JsonNode p1 = call(DEMO_OWNER, post("/supplier-payments"), payment(project, mill, "10000", "bank_transfer"), 200);
        assertEquals("PAY-0001", p1.path("paymentNumber").asText());
        assertEquals("PIN-0001", p1.path("allocations").get(0).path("invoiceNumber").asText());
        JsonNode owed = owed(project, today.plusDays(45)).get(0);
        assertEquals(0, new BigDecimal("16294").compareTo(owed.path("invoiced").decimalValue()));
        assertEquals(0, new BigDecimal("10000").compareTo(owed.path("paid").decimalValue()));
        assertEquals(0, new BigDecimal("6294").compareTo(owed.path("days1To30").decimalValue()));
        assertEquals(2, owed.path("openInvoices").asInt());
        call(viewer, post("/supplier-payments"), payment(project, mill, "1", "cash"), 403);
        call(DEMO_OWNER, post("/supplier-payments"), payment(project, bakery, "1", "cash"), 400);

        // A paid invoice is not cancelled while the payment is on it; the payment is cancelled with a reason first.
        call(DEMO_OWNER, post("/purchase-invoices/" + pin1.path("invoiceId").asText() + "/cancel"), Map.of("reason", "Wrong price"), 409);
        String p1Path = "/supplier-payments/" + p1.path("paymentId").asText();
        call(DEMO_OWNER, post(p1Path + "/cancel"), Map.of("reason", " "), 400);
        call(DEMO_OWNER, post(p1Path + "/cancel"), Map.of("reason", "Sent twice"), 200);
        assertEquals(0, new BigDecimal("13579").compareTo(invoiceOf(pin1).path("balance").decimalValue()));
        assertBalancesAddUp(project, today);

        // Cancelled: PIN-0002's receipt can go on a new invoice.
        String pin2Path = "/purchase-invoices/" + pin2.path("invoiceId").asText();
        assertEquals("cancelled", call(DEMO_OWNER, post(pin2Path + "/cancel"), Map.of("reason", "Wrong number"), 200).path("status").asText());
        assertEquals(2, candidates(project, mill).size());
        JsonNode pin3 = call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, mill, List.of(r4), today, "T-2", null), 200);
        assertEquals("PIN-0003", pin3.path("invoiceNumber").asText());

        // 13,000 paid and 3,294 settled by an offset for a return credit: nothing is owed.
        call(DEMO_OWNER, post("/supplier-payments"), payment(project, mill, "13000", "bank_transfer"), 200);
        JsonNode offset = call(DEMO_OWNER, post("/supplier-payments"), payment(project, mill, "3294", "offset"), 200);
        assertEquals(0, new BigDecimal("3294").compareTo(offset.path("allocated").decimalValue()));
        assertEquals(0, owed(project, today).size());
        assertEquals(0, BigDecimal.ZERO.compareTo(invoiceOf(pin3).path("balance").decimalValue()));
        assertBalancesAddUp(project, today);
        assertEquals(3, call(viewer, get("/supplier-payments").param("projectId", project), null, 200).size());
        call("unrelated-user", get("/payables").param("projectId", project), null, 403);
    }

    /** What is received and on no invoice is listed by supplier, leaves when it is invoiced and returns when the invoice is cancelled. */
    @Test
    void receiptsWithNoInvoiceAreListedBySupplierAndOwedNowhere() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Unbilled " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String mill = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Mill Co " + tag, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        String flour = item(project, "UB-FLOUR-" + tag);
        assertEquals(0, unbilled(DEMO_OWNER, project).size());

        // Two receipts from Mill Co at 1,000, one with no price, and one from a name that is no partner.
        JsonNode priced = order(project, "Mill Co " + tag, flour, "10", new BigDecimal("1000"));
        String pricedLine = priced.path("lines").get(0).path("lineId").asText();
        receive(priced, pricedLine, "3");
        receive(priced, pricedLine, "4");
        JsonNode unpriced = order(project, "Mill Co " + tag, flour, "1", null);
        receive(unpriced, unpriced.path("lines").get(0).path("lineId").asText(), "1");
        JsonNode stranger = order(project, "Mill Co " + tag, flour, "2", new BigDecimal("500"));
        receive(stranger, stranger.path("lines").get(0).path("lineId").asText(), "2");
        // An older order can carry a name that no partner has; new ones must name a supplier, so it is set here.
        assertEquals(1, jdbc.update("update purchase_order set supplier_id = null, supplier_name = ? where purchase_order_id = ?",
            "Corner Shop " + tag, stranger.path("purchaseOrderId").asText()));

        String viewer = member(project);
        JsonNode rows = unbilled(viewer, project);
        assertEquals(2, rows.size());
        assertEquals(mill, rows.get(0).path("partnerId").asText());
        assertEquals(3, rows.get(0).path("receiptCount").asInt());
        assertEquals(1, rows.get(0).path("unpricedCount").asInt());
        assertEquals(0, new BigDecimal("7000").compareTo(rows.get(0).path("supplyAmount").decimalValue()));
        assertEquals(today.toString(), rows.get(0).path("oldestReceivedOn").asText());
        assertTrue(rows.get(1).path("partnerId").isNull());
        assertEquals("Corner Shop " + tag, rows.get(1).path("partnerName").asText());
        assertEquals(0, new BigDecimal("1000").compareTo(rows.get(1).path("supplyAmount").decimalValue()));
        assertEquals(0, owed(project, today).size());

        String first = rows.get(0).path("receipts").get(0).path("receiptId").asText();
        JsonNode pin = call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, mill, List.of(first), today, null, null), 200);
        assertEquals(0, new BigDecimal("4000").compareTo(unbilled(DEMO_OWNER, project).get(0).path("supplyAmount").decimalValue()));
        call(DEMO_OWNER, post("/purchase-invoices/" + pin.path("invoiceId").asText() + "/cancel"), Map.of("reason", "Wrong"), 200);
        assertEquals(0, new BigDecimal("7000").compareTo(unbilled(DEMO_OWNER, project).get(0).path("supplyAmount").decimalValue()));

        call("unrelated-user", get("/purchase-invoices/unbilled").param("projectId", project), null, 403);
    }

    /** Only the oldest 50 of a supplier's receipts are told one by one; the count, amount and unpriced count are of all. */
    @Test
    void aLongListOfReceiptsIsCutButCountedWhole() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Unbilled many " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Mill Co " + tag, "customer", false,
            "supplier", true), 200);
        JsonNode order = order(project, "Mill Co " + tag, item(project, "UB-MANY-" + tag), "60", new BigDecimal("0.6"));
        String line = order.path("lines").get(0).path("lineId").asText();
        for (int at = 0; at < 52; at++) receive(order, line, "1");

        JsonNode row = unbilled(DEMO_OWNER, project).get(0);
        assertEquals(52, row.path("receiptCount").asInt());
        assertEquals(50, row.path("receipts").size());
        // 0.6 won rounds to 1 receipt by receipt: 52, not the 31 that rounding the sum would give.
        assertEquals(0, new BigDecimal("52").compareTo(row.path("supplyAmount").decimalValue()));
    }

    /** An older order keeps only a name; it is its supplier's candidate by that name, ignoring case and spaces, and no one else's. */
    @Test
    void candidatesFindAnOlderOrderByTheSuppliersName() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "By name " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String mill = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Mill Co " + tag, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        String oat = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Oat Co " + tag, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        String flour = item(project, "BN-FLOUR-" + tag);
        for (String kept : List.of("  MILL CO " + tag + " ", "Corner Shop " + tag)) {
            JsonNode order = order(project, "Mill Co " + tag, flour, "1", new BigDecimal("100"));
            receive(order, order.path("lines").get(0).path("lineId").asText(), "1");
            assertEquals(1, jdbc.update("update purchase_order set supplier_id = null, supplier_name = ? where purchase_order_id = ?",
                kept, order.path("purchaseOrderId").asText()));
        }

        assertEquals(1, candidates(project, mill).size());
        assertEquals(0, candidates(project, oat).size());
    }

    /**
     * A line with nothing left of it leaves the list by itself, except while its replacement is to come or a credit above 0 waits
     * for an invoice; the rest a person closes with a reason, and billing one opens it again (ADR-106).
     */
    @Test
    void receiptsNoInvoiceWillComeForLeaveTheList() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Closing " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String other = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Other " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String name = "Mill Co " + tag;
        String mill = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        String flour = item(project, "CL-FLOUR-" + tag);

        // All sent back and not to be replaced: gone. With a replacement to come it stays, and the replacement shows beside it.
        String plain = returnAll(project, name, flour, "1000", false);
        String swapping = returnAll(project, name, flour, "200", true);
        assertEquals(1, unbilled(DEMO_OWNER, project).get(0).path("receiptCount").asInt());
        assertEquals(0, new BigDecimal("10").compareTo(unbilled(DEMO_OWNER, project).get(0).path("receipts").get(0)
            .path("replacementOnLine").decimalValue()));
        JsonNode swap = call(DEMO_OWNER, get("/purchase-orders/" + swapping), null, 200);
        receive(swap, swap.path("lines").get(0).path("lineId").asText(), "10");
        assertEquals(2, unbilled(DEMO_OWNER, project).get(0).path("receiptCount").asInt());
        // A closed order gets no replacement, so it is like any return.
        String closedOrder = returnSome(project, name, flour, "20", "4", "10", true);
        call(DEMO_OWNER, post("/purchase-orders/" + closedOrder + "/close"), Map.of("reason", "No more"), 200);
        returnMore(closedOrder, "6");
        // A credit of 0 asks for nothing; a credit above 0 will be set against an invoice, so the receipt stays.
        credit(plain, "0");
        assertEquals(2, unbilled(DEMO_OWNER, project).get(0).path("receiptCount").asInt());
        String credited = returnAll(project, name, flour, "7", false);
        credit(credited, "70");
        JsonNode rows = unbilled(DEMO_OWNER, project).get(0);
        assertEquals(3, rows.path("receiptCount").asInt());

        // Closing: a reason, a viewer refused, another project's receipt not found, the same request twice.
        String receipt = rows.path("receipts").get(0).path("receiptId").asText();
        String path = "/purchase-invoices/unbilled/" + receipt;
        Map<String, Object> close = Map.of("projectId", project, "reason", "Billed once for both", "requestId",
            UUID.randomUUID().toString());
        call(member(project), post(path + "/close"), close, 403);
        call(DEMO_OWNER, post(path + "/close"), Map.of("projectId", other, "reason", "x", "requestId", UUID.randomUUID().toString()), 404);
        call(DEMO_OWNER, post(path + "/close"), Map.of("projectId", project, "reason", " ", "requestId", UUID.randomUUID().toString()), 400);
        // Text the database cannot keep is refused as bad input, not as a conflict.
        call(DEMO_OWNER, post(path + "/close"), Map.of("projectId", project, "reason", "a\u0000b", "requestId",
            UUID.randomUUID().toString()), 400);
        call(DEMO_OWNER, post(path + "/close"), Map.of("projectId", project, "reason", "x", "requestId", "a\u0000b"), 400);
        assertTrue(call(DEMO_OWNER, post(path + "/close"), close, 200).path("closed").asBoolean());
        assertTrue(call(DEMO_OWNER, post(path + "/close"), close, 200).path("closed").asBoolean());
        call(DEMO_OWNER, post("/purchase-invoices/unbilled/" + rows.path("receipts").get(1).path("receiptId").asText() + "/close"),
            close, 409);
        assertEquals(2, unbilled(DEMO_OWNER, project).get(0).path("receiptCount").asInt());
        JsonNode closedList = call(DEMO_OWNER, get("/purchase-invoices/unbilled/closed").param("projectId", project), null, 200);
        assertEquals("Billed once for both", closedList.path("rows").get(0).path("reason").asText());
        assertTrue(candidates(project, mill).findValuesAsText("closedReason").contains("Billed once for both"));

        // Opened and closed again, then billed: it is opened by the invoice, and cancelling brings it back to the list.
        call(DEMO_OWNER, post(path + "/reopen"), Map.of("projectId", project, "requestId", UUID.randomUUID().toString()), 200);
        call(DEMO_OWNER, post(path + "/reopen"), Map.of("projectId", project, "requestId", UUID.randomUUID().toString()), 409);
        call(DEMO_OWNER, post(path + "/close"), Map.of("projectId", project, "reason", "Again", "requestId",
            UUID.randomUUID().toString()), 200);
        JsonNode pin = call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, mill, List.of(receipt), today, null, null), 200);
        assertEquals(0, call(DEMO_OWNER, get("/purchase-invoices/unbilled/closed").param("projectId", project), null, 200)
            .path("rows").size());
        call(DEMO_OWNER, post(path + "/close"), Map.of("projectId", project, "reason", "x", "requestId", UUID.randomUUID().toString()), 409);
        call(DEMO_OWNER, post("/purchase-invoices/" + pin.path("invoiceId").asText() + "/cancel"), Map.of("reason", "Wrong"), 200);
        assertEquals(3, unbilled(DEMO_OWNER, project).get(0).path("receiptCount").asInt());
    }

    /** Several receipts are closed with one reason, all of them or none (ADR-106 decision 9). */
    @Test
    void severalReceiptsCloseTogetherOrNotAtAll() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Many " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String mill = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Mill Co " + tag, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        JsonNode order = order(project, "Mill Co " + tag, item(project, "MN-" + tag), "4", new BigDecimal("100"));
        String line = order.path("lines").get(0).path("lineId").asText();
        for (int at = 0; at < 4; at++) receive(order, line, "1");
        List<String> ids = unbilled(DEMO_OWNER, project).get(0).path("receipts").findValuesAsText("receiptId");
        call(DEMO_OWNER, post("/purchase-invoices"), invoice(project, mill, List.of(ids.get(0)), today, null, null), 200);
        String path = "/purchase-invoices/unbilled/close";
        String request = UUID.randomUUID().toString();

        // One billed, one unknown or a viewer: nothing is closed.
        // The one in the way is named.
        String refused = message(post(path), Map.of("projectId", project, "receiptIds", ids, "reason", "x", "requestId", request), 409);
        assertTrue(refused.startsWith("PO-0001 MN-" + tag + " (" + today + ") is on a purchase invoice already"), refused);
        call(DEMO_OWNER, post(path), Map.of("projectId", project, "receiptIds", List.of(ids.get(1), "nobody"), "reason", "x",
            "requestId", request), 404);
        call(member(project), post(path), Map.of("projectId", project, "receiptIds", ids.subList(1, 3), "reason", "x",
            "requestId", request), 403);
        call(DEMO_OWNER, post(path), Map.of("projectId", project, "receiptIds", List.of(), "reason", "x", "requestId", request), 400);
        call(DEMO_OWNER, post(path), Map.of("projectId", project, "receiptIds", ids.subList(1, 3), "reason", "x",
            "requestId", "r".repeat(97)), 400);
        assertEquals(3, unbilled(DEMO_OWNER, project).get(0).path("receiptCount").asInt());

        Map<String, Object> two = Map.of("projectId", project, "receiptIds", ids.subList(1, 3), "reason", "Not billed", "requestId",
            request);
        assertEquals(2, call(DEMO_OWNER, post(path), two, 200).size());
        // Sent again, in another order, it answers the same; with other receipts the request id is refused.
        assertEquals(2, call(DEMO_OWNER, post(path), Map.of("projectId", project, "receiptIds", List.of(ids.get(2), ids.get(1)),
            "reason", "Not billed", "requestId", request), 200).size());
        call(DEMO_OWNER, post(path), Map.of("projectId", project, "receiptIds", List.of(ids.get(1)), "reason", "x",
            "requestId", request), 409);
        call(DEMO_OWNER, post(path), Map.of("projectId", project, "receiptIds", ids.subList(1, 4), "reason", "x",
            "requestId", request), 409);
        call(DEMO_OWNER, post(path), Map.of("projectId", project, "receiptIds", ids.subList(2, 4), "reason", "x",
            "requestId", UUID.randomUUID().toString()), 409);
        assertEquals(1, unbilled(DEMO_OWNER, project).get(0).path("receiptCount").asInt());
    }

    private String message(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))
            .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        assertEquals(expected, response.getStatus(), response.getContentAsString());
        return mapper.readTree(response.getContentAsString()).path("message").asText();
    }

    private String returnAll(String project, String supplier, String itemId, String price, boolean replacement) throws Exception {
        return returnSome(project, supplier, itemId, "10", "10", price, replacement);
    }

    /** An order of {@code quantity} at a price, all received, of which {@code back} went back; answers the order's id. */
    private String returnSome(String project, String supplier, String itemId, String quantity, String back, String price,
                              boolean replacement) throws Exception {
        JsonNode order = order(project, supplier, itemId, quantity, new BigDecimal(price));
        receive(order, order.path("lines").get(0).path("lineId").asText(), quantity.equals("20") ? "10" : quantity);
        String id = order.path("purchaseOrderId").asText();
        sendBack(id, back, replacement);
        return id;
    }

    private void returnMore(String orderId, String quantity) throws Exception {
        sendBack(orderId, quantity, false);
    }

    private void sendBack(String orderId, String quantity, boolean replacement) throws Exception {
        JsonNode order = call(DEMO_OWNER, get("/purchase-orders/" + orderId), null, 200);
        String stock = order.path("receipts").get(0).path("inventoryId").asText();
        call(DEMO_OWNER, post("/purchase-orders/" + orderId + "/returns"), Map.of("requestId", UUID.randomUUID().toString(),
            "lineId", order.path("lines").get(0).path("lineId").asText(), "inventoryId", stock, "quantity",
            new BigDecimal(quantity), "reason", "Wet", "replacement", replacement), 200);
    }

    private void credit(String orderId, String amount) throws Exception {
        String returned = call(DEMO_OWNER, get("/purchase-orders/" + orderId), null, 200).path("returns").get(0).path("returnId").asText();
        call(DEMO_OWNER, post("/purchase-orders/" + orderId + "/returns/" + returned + "/credit"),
            Map.of("amount", new BigDecimal(amount)), 200);
    }

    private JsonNode unbilled(String user, String project) throws Exception {
        return call(user, get("/purchase-invoices/unbilled").param("projectId", project), null, 200);
    }

    private void assertBalancesAddUp(String project, LocalDate on) throws Exception {
        BigDecimal recorded = jdbc.queryForObject("select coalesce(sum(total_amount),0) from purchase_invoice where project_id = ? and status = 'recorded'",
            BigDecimal.class, project);
        BigDecimal live = jdbc.queryForObject("select coalesce(sum(amount),0) from supplier_payment_allocation where project_id = ? and released_at is null",
            BigDecimal.class, project);
        BigDecimal owed = BigDecimal.ZERO;
        for (JsonNode row : owed(project, on)) {
            BigDecimal aged = BigDecimal.ZERO;
            for (String bucket : List.of("notDue", "days1To30", "days31To60", "days61To90", "over90")) {
                aged = aged.add(row.path(bucket).decimalValue());
            }
            assertEquals(0, row.path("balance").decimalValue().compareTo(aged));
            owed = owed.add(row.path("balance").decimalValue());
        }
        assertEquals(0, recorded.subtract(live).compareTo(owed));
    }

    private JsonNode order(String project, String supplier, String itemId, String quantity, BigDecimal price) throws Exception {
        Map<String, Object> line = new HashMap<>(Map.of("itemId", itemId, "quantity", new BigDecimal(quantity)));
        if (price != null) line.put("unitPrice", price);
        JsonNode draft = call(DEMO_OWNER, post("/purchase-orders"), Map.of("projectId", project, "supplierName", supplier,
            "lines", List.of(line)), 200);
        return call(DEMO_OWNER, post("/purchase-orders/" + draft.path("purchaseOrderId").asText() + "/order"), null, 200);
    }

    private void receive(JsonNode order, String lineId, String quantity) throws Exception {
        call(DEMO_OWNER, post("/purchase-orders/" + order.path("purchaseOrderId").asText() + "/receipts"), Map.of("requestId",
            UUID.randomUUID().toString(), "lines", List.of(Map.of("lineId", lineId, "quantity", new BigDecimal(quantity), "location", "RM"))), 200);
    }

    private JsonNode candidates(String project, String supplier) throws Exception {
        return call(DEMO_OWNER, get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", supplier), null, 200);
    }

    private static Map<String, Object> invoice(String project, String supplier, List<String> receipts, LocalDate on, String number,
                                               String supplierTotal) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", supplier, "receiptIds", receipts,
            "issueDate", on.toString(), "taxType", "taxable", "requestId", UUID.randomUUID().toString()));
        body.put("supplierInvoiceNumber", number);
        body.put("supplierTotal", supplierTotal == null ? null : new BigDecimal(supplierTotal));
        return body;
    }

    private static Map<String, Object> payment(String project, String supplier, String amount, String method) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", supplier, "paidOn", LocalDate.now().toString(),
            "amount", new BigDecimal(amount), "method", method, "requestId", UUID.randomUUID().toString()));
        body.put("allocations", null);
        return body;
    }

    private JsonNode invoiceOf(JsonNode invoice) throws Exception {
        return call(DEMO_OWNER, get("/purchase-invoices/" + invoice.path("invoiceId").asText()), null, 200);
    }

    private JsonNode owed(String project, LocalDate on) throws Exception {
        return call(DEMO_OWNER, get("/payables").param("projectId", project).param("asOf", on.toString()), null, 200);
    }

    private String item(String projectId, String code) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", projectId, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", "raw_material", "unitId", "unit_kg"), 200).path("itemId").asText();
    }

    private String member(String projectId) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), projectId, id, "viewer");
        return id;
    }

    private JsonNode call(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        String content = response.getContentAsString();
        JsonNode parsed = content.isBlank() ? mapper.createObjectNode() : mapper.readTree(content);
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
