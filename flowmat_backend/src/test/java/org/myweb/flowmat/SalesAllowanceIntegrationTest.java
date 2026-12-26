package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Credit notes with nothing coming back (docs/architecture/adr/ADR-094-sales-allowances.md): supply amounts taken off invoice
 * lines, never more than a line billed together with the returns credited on it, seen by the invoice, the journal, the tax export
 * and the order margin.
 */
@AutoConfigureMockMvc
class SalesAllowanceIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private ProjectCalendarQuery calendar;

    /** A project with 8 loaves billed at 1,000 on one taxable invoice (8,800). */
    private record Sold(String project, String bakery, String invoice, String invoiceLine, String shipmentLine, LocalDate today) {
    }

    private Sold sold() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = ok(post("/projects"), Map.of("projectName", "Allowance " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        LocalDate today = calendar.today(project);
        ok(put("/billing-profiles/" + project), Map.of("companyName", "Mill Works " + tag, "businessNumber", "123-45-67891"));
        String bakery = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true,
            "businessNumber", "220-81-62517")).path("partnerId").asText();
        String bread = ok(post("/items"), Map.of("projectId", project, "itemCode", "AL-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N")).path("itemId").asText();
        String shelf = ok(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 20, "location", "FG"))
            .path("inventoryId").asText();
        JsonNode order = ok(post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", 8, "unitPrice", 1000))));
        String orderId = order.path("salesOrderId").asText();
        ok(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0));
        JsonNode shipment = ok(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", "al-" + UUID.randomUUID(), "lines", List.of(Map.of(
                "orderLineId", order.path("lines").get(0).path("lineId").asText(), "inventoryId", shelf, "quantity", 8))));
        JsonNode invoice = ok(post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery,
            "shipmentIds", List.of(shipment.path("shipmentId").asText()), "issueDate", today.toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()));
        return new Sold(project, bakery, invoice.path("invoiceId").asText(), invoice.path("lines").get(0).path("lineId").asText(),
            shipment.path("lines").get(0).path("lineId").asText(), today);
    }

    @Test
    void aPriceReductionComesOffTheInvoiceAndTheMargin() throws Exception {
        Sold s = sold();
        assertDecimal("8000", lines(s).get(0).path("leftSupply"));

        // Refused: no reason, part of a won, more than the line billed, a line twice, another invoice's line, before the invoice.
        call(post("/sales-credit-notes"), reduce(s, "500", s.today(), null), 400);
        call(post("/sales-credit-notes"), reduce(s, "0.5", s.today(), "Dented"), 400);
        call(post("/sales-credit-notes"), reduce(s, "8001", s.today(), "Dented"), 409);
        Map<String, Object> twice = reduce(s, "500", s.today(), "Dented");
        twice.put("allowances", List.of(allowance(s.invoiceLine(), "1"), allowance(s.invoiceLine(), "1")));
        call(post("/sales-credit-notes"), twice, 400);
        twice.put("allowances", List.of(allowance("nothing", "1")));
        call(post("/sales-credit-notes"), twice, 400);
        call(post("/sales-credit-notes"), reduce(s, "500", s.today().minusDays(1), "Dented"), 400);

        JsonNode preview = ok(post("/sales-credit-notes/preview"),
            Map.of("invoiceId", s.invoice(), "allowances", List.of(allowance(s.invoiceLine(), "1005"))));
        assertDecimal("1005", preview.path("supplyAmount"));
        assertDecimal("100", preview.path("taxAmount"));

        Map<String, Object> first = reduce(s, "1005", s.today(), "Dented bags");
        JsonNode note = ok(post("/sales-credit-notes"), first);
        assertEquals("allowance", note.path("kind").asText());
        assertDecimal("1105", note.path("totalAmount"));
        assertTrue(note.path("lines").get(0).path("returnId").isNull(), note.toString());
        assertEquals(note.path("creditNoteId").asText(), ok(post("/sales-credit-notes"), first).path("creditNoteId").asText());
        assertDecimal("7695", ok(get("/sales-invoices/" + s.invoice()), null).path("balance"));
        assertDecimal("6995", lines(s).get(0).path("leftSupply"));
        assertDecimal("6995", margin(s).path("revenue"));
        call(post("/sales-invoices/" + s.invoice() + "/cancel"), Map.of("reason", "Oops"), 409);

        String day = s.today().toString();
        String journal = text(get("/accounting-export").param("projectId", s.project()).param("from", day).param("to", day));
        assertTrue(journal.contains("CN-0001,sales_credit,1,401,매출,1005,0"), journal);
        String tax = text(get("/sales-invoices/tax-export").param("projectId", s.project()).param("from", day).param("to", day));
        assertTrue(tax.contains("-1005,-100,-1105"), tax);
        assertTrue(tax.contains("Amends INV-0001 (price reduction): Dented bags"), tax);

        ok(post("/sales-credit-notes/" + note.path("creditNoteId").asText() + "/cancel"), Map.of("reason", "Agreed otherwise"));
        assertDecimal("8800", ok(get("/sales-invoices/" + s.invoice()), null).path("balance"));
        assertDecimal("8000", lines(s).get(0).path("leftSupply"));
        assertDecimal("8000", margin(s).path("revenue"));
    }

    @Test
    void returnsAndReductionsTogetherTakeNoMoreThanTheLineBilled() throws Exception {
        Sold s = sold();
        String five = back(s, "5");
        ok(post("/sales-credit-notes"), returns(s, five));
        // 5,000 of the line came off with the return, so 3,000 is left.
        call(post("/sales-credit-notes"), reduce(s, "3001", s.today(), "Late"), 409);
        ok(post("/sales-credit-notes"), reduce(s, "2000", s.today(), "Late"));
        // 2 more back would be 2,000 with only 1,000 left.
        String two = back(s, "2");
        call(post("/sales-credit-notes"), returns(s, two), 409);
        // It says which credit note to cancel.
        String refusal = text(post("/sales-credit-notes"), returns(s, two), 409);
        assertTrue(refusal.contains("has a price reduction on CN-0002"), refusal);
        call(post("/sales-credit-notes/preview"), Map.of("invoiceId", s.invoice(), "returnIds", List.of(two)), 409);
        assertDecimal("1000", lines(s).get(0).path("leftSupply"));
    }

    @Test
    void theReductionThatTakesTheLastOfAnInvoiceTakesTheTaxThatRoundingLeft() throws Exception {
        Sold s = sold();
        // 8,000 and 800 of tax, taken off as 4,005 and 3,995: a tenth of each rounded down would leave 1 won owed.
        JsonNode first = ok(post("/sales-credit-notes"), reduce(s, "4005", s.today(), "Price cut"));
        assertDecimal("400", first.path("taxAmount"));
        JsonNode last = ok(post("/sales-credit-notes"), reduce(s, "3995", s.today(), "Price cut"));
        assertDecimal("400", last.path("taxAmount"));
        assertDecimal("0", ok(get("/sales-invoices/" + s.invoice()), null).path("balance"));

        // Cancelled and entered again in another order, the last one still takes what is left.
        ok(post("/sales-credit-notes/" + first.path("creditNoteId").asText() + "/cancel"), Map.of("reason", "Wrong"));
        assertDecimal("200", ok(post("/sales-credit-notes"), reduce(s, "2005", s.today(), "Price cut")).path("taxAmount"));
        assertDecimal("200", ok(post("/sales-credit-notes"), reduce(s, "2000", s.today(), "Price cut")).path("taxAmount"));
        assertDecimal("0", ok(get("/sales-invoices/" + s.invoice()), null).path("balance"));
    }

    @Test
    void moneyAlreadyReceivedIsReleasedForAReduction() throws Exception {
        Sold s = sold();
        String payment = ok(post("/customer-payments"), Map.of("projectId", s.project(), "partnerId", s.bakery(),
            "receivedOn", s.today().toString(), "amount", new BigDecimal("8800"), "method", "bank_transfer",
            "requestId", UUID.randomUUID().toString())).path("paymentId").asText();
        Map<String, Object> body = reduce(s, "1000", s.today(), "Agreed");
        call(post("/sales-credit-notes"), body, 409);
        body.put("releases", List.of(Map.of("paymentId", payment, "amount", new BigDecimal("1100"))));
        ok(post("/sales-credit-notes"), body);
        assertDecimal("0", ok(get("/sales-invoices/" + s.invoice()), null).path("balance"));
    }

    /** Two reductions sent at once for the whole line: the billing lock lets one through. */
    @Test
    void twoAtOnceTakeTheLineOnce() throws Exception {
        Sold s = sold();
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<Integer>> sent = java.util.stream.IntStream.range(0, 2).mapToObj(n -> CompletableFuture.supplyAsync(() -> {
            try {
                go.await();
                return status(post("/sales-credit-notes"), reduce(s, "8000", s.today(), "Race " + n));
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        })).toList();
        go.countDown();
        assertEquals(List.of(200, 409), sent.stream().map(CompletableFuture::join).sorted().toList());
        assertDecimal("0", ok(get("/sales-invoices/" + s.invoice()), null).path("balance"));
    }

    private JsonNode lines(Sold s) throws Exception {
        return ok(get("/sales-invoices/" + s.invoice() + "/allowance-lines"), null);
    }

    private JsonNode margin(Sold s) throws Exception {
        return ok(get("/sales-margins").param("projectId", s.project()), null).get(0);
    }

    private String back(Sold s, String quantity) throws Exception {
        return ok(post("/sales-returns"), Map.of("shipmentLineId", s.shipmentLine(), "quantity", new BigDecimal(quantity),
            "returnedOn", s.today().toString(), "reason", "Returned", "replace", false, "requestId", "al-" + UUID.randomUUID()))
            .path("returnId").asText();
    }

    private static Map<String, Object> returns(Sold s, String returnId) {
        return new HashMap<>(Map.of("invoiceId", s.invoice(), "returnIds", List.of(returnId), "issueDate", s.today().toString(),
            "reason", "Returned", "requestId", UUID.randomUUID().toString()));
    }

    private static Map<String, Object> allowance(String invoiceLineId, String supply) {
        return Map.of("invoiceLineId", invoiceLineId, "supplyAmount", new BigDecimal(supply));
    }

    private static Map<String, Object> reduce(Sold s, String supply, LocalDate on, String reason) {
        Map<String, Object> body = new HashMap<>(Map.of("invoiceId", s.invoice(), "issueDate", on.toString(),
            "allowances", List.of(allowance(s.invoiceLine(), supply)), "requestId", UUID.randomUUID().toString()));
        body.put("reason", reason);
        return body;
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
    }

    private String text(MockHttpServletRequestBuilder request) throws Exception {
        var response = mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertEquals(200, response.getStatus());
        return response.getContentAsString(StandardCharsets.UTF_8);
    }

    private String text(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))
            .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        assertEquals(expected, response.getStatus());
        return response.getContentAsString(StandardCharsets.UTF_8);
    }

    private int status(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))
            .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        return mvc.perform(request).andReturn().getResponse().getStatus();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return call(request, body, 200);
    }

    private JsonNode call(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
