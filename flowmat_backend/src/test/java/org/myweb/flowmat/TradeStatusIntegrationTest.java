package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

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
 * Sales and purchases by partner and item (docs/architecture/adr/ADR-121-trade-status.md): every grouping adds up to the month totals
 * of the same days, with returns, allowances and credit notes taken off and cancelled documents left out.
 */
@AutoConfigureMockMvc
class TradeStatusIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    private String project;
    /** The first day of this month, and of the one before. */
    private LocalDate month;
    private LocalDate earlier;
    private LocalDate today;
    private String bread;
    private String cake;

    @Test
    void salesAddUpToTheMonthTotals() throws Exception {
        start();
        String bakery = partner("Bakery", true);
        String cafe = partner("Cafe", true);
        // A price that rounds: 3 x 333.35 = 1000.05, 1,000 won.
        JsonNode old = sell(bakery, earlier, 3, "333.35", 1, "5000");
        JsonNode now = sell(bakery, today, 10, "1000", 2, "5000");
        sell(cafe, today, 1, "1000", 0, null);
        JsonNode cancelled = sell(cafe, today, 7, "1000", 0, null);
        ok(post("/sales-invoices/" + cancelled.path("invoiceId").asText() + "/cancel"), Map.of("reason", "Wrong"));

        // 4 come back: 4,000 off with their quantity. A price cut on last month's invoice comes off this month, with no quantity.
        String shipmentLine = ok(get("/sales-shipments/" + now.path("lines").get(0).path("shipmentId").asText()), null)
            .path("lines").get(0).path("lineId").asText();
        String back = ok(post("/sales-returns"), Map.of("shipmentLineId", shipmentLine, "quantity", 4, "returnedOn", today.toString(),
            "reason", "Torn", "replace", false, "requestId", id())).path("returnId").asText();
        ok(post("/sales-credit-notes"), Map.of("invoiceId", now.path("invoiceId").asText(), "returnIds", List.of(back),
            "issueDate", today.toString(), "reason", "Torn", "requestId", id()));
        ok(post("/sales-credit-notes"), Map.of("invoiceId", old.path("invoiceId").asText(), "allowances", List.of(Map.of(
            "invoiceLineId", old.path("lines").get(0).path("lineId").asText(), "supplyAmount", 100)), "issueDate", today.toString(),
            "reason", "Late", "requestId", id()));

        JsonNode byPartner = status("sales", "partner");
        assertThat(byPartner.path("rows").findValuesAsText("partnerName")).containsExactly("Bakery", "Cafe");
        won(byPartner.path("rows").get(0).path("supplyAmount"), "15900");
        won(byPartner.path("rows").get(0).path("earlierSupplyAmount"), "6000");
        assertThat(byPartner.path("rows").get(0).path("quantity").isNull()).isTrue();
        JsonNode byItem = status("sales", "item");
        JsonNode ofBread = row(byItem, bread);
        won(ofBread.path("quantity"), "7");
        won(ofBread.path("supplyAmount"), "6900");
        won(ofBread.path("earlierQuantity"), "3");
        won(ofBread.path("earlierSupplyAmount"), "1000");
        addsUp("sales", "15900", "16900", "6000");

        // The row's documents add up to it, and only it.
        JsonNode documents = ok(asked("/trade-status/documents", "sales").param("itemId", bread).param("unitCode", ofBread.path("unitCode").asText())
            .param("partnerId", bakery), null).path("documents");
        assertThat(documents).hasSize(3);
        assertThat(documents.valueStream().map(one -> one.path("supplyAmount").decimalValue()).reduce(BigDecimal.ZERO, BigDecimal::add))
            .isEqualByComparingTo("5900");
        assertThat(documents.findValuesAsText("kind")).containsOnly("credit", "invoice");
    }

    @Test
    void purchasesAddUpAndReceiptsBilledAgainCountOnce() throws Exception {
        start();
        String mill = partner("Mill", false);
        bill(mill, receive(5, 200), earlier);
        String receipt = receive(10, 1000);
        JsonNode wrong = bill(mill, receipt, today);
        // Part off: money and no quantity. Then the rest, letting the receipt go to another invoice at 9,000.
        ok(post("/purchase-credit-notes"), credit(wrong, "4000", false));
        JsonNode part = row(status("purchase", "item"), bread);
        won(part.path("quantity"), "10");
        won(part.path("supplyAmount"), "6000");
        ok(post("/purchase-credit-notes"), credit(wrong, "6000", true));
        won(row(status("purchase", "item"), bread).path("quantity"), "0");
        bill(mill, receipt, today);

        JsonNode now = row(status("purchase", "item"), bread);
        won(now.path("quantity"), "10");
        won(now.path("earlierQuantity"), "5");
        addsUp("purchase", "10000", "10000", "1000");
    }

    /** What went back comes off once, on the day of the credit note that takes its money off; not before, and not for an offset. */
    @Test
    void goodsSentBackComeOffWithTheirCreditNote() throws Exception {
        start();
        String mill = partner("Mill", false);
        JsonNode order = ok(post("/purchase-orders"), Map.of("projectId", project, "supplierName", "Mill",
            "lines", List.of(Map.of("itemId", bread, "quantity", 10, "unitPrice", 1000))));
        String path = "/purchase-orders/" + order.path("purchaseOrderId").asText();
        ok(post(path + "/order"), null);
        String line = order.path("lines").get(0).path("lineId").asText();
        JsonNode received = ok(post(path + "/receipts"), Map.of("requestId", id(), "lines", List.of(Map.of("lineId", line, "quantity", 10,
            "location", "R1")))).path("receipts").get(0);
        JsonNode bought = bill(mill, received.path("receiptId").asText(), earlier);
        String back = ok(post(path + "/returns"), Map.of("requestId", id(), "lineId", line, "inventoryId", received.path("inventoryId").asText(),
            "quantity", 4, "reason", "Wet", "replacement", false)).path("returns").get(0).path("returnId").asText();
        ok(post(path + "/returns/" + back + "/credit"), Map.of("amount", 4400, "creditNote", "RC-1"));
        // Its money is still in the amounts, so its quantity is too.
        JsonNode row = row(status("purchase", "item"), bread);
        won(row.path("quantity"), "0");
        won(row.path("earlierQuantity"), "10");

        // Two notes share the return: the quantity comes off on the first and stays off when that one is cancelled.
        String first = ok(post("/purchase-credit-notes"), forReturn(bought, "2000", back, 2200)).path("creditNoteId").asText();
        ok(post("/purchase-credit-notes"), forReturn(bought, "1000", back, 1100));
        returnedOnce("-3000");
        ok(post("/purchase-credit-notes/" + first + "/cancel"), Map.of("reason", "Wrong"));
        returnedOnce("-1000");

        // The rest off, letting the receipt go: the invoice's 10 are all off, the 4 among them, and billed again they are 10.
        Map<String, Object> rest = forReturn(bought, "9000", back, 3300);
        rest.put("freeReceipts", true);
        ok(post("/purchase-credit-notes"), rest);
        row = row(status("purchase", "item"), bread);
        won(row.path("quantity"), "-10");
        won(row.path("earlierQuantity"), "10");
        addsUp("purchase", "-10000", "-10000", "10000");
        bill(mill, received.path("receiptId").asText(), today);
        won(row(status("purchase", "partner_item"), bread).path("quantity"), "0");
    }

    private void returnedOnce(String supply) throws Exception {
        for (String by : List.of("item", "partner_item")) {
            JsonNode row = row(status("purchase", by), bread);
            won(row.path("quantity"), "-4");
            won(row.path("earlierQuantity"), "10");
        }
        addsUp("purchase", supply, supply, "10000");
        JsonNode documents = ok(asked("/trade-status/documents", "purchase").param("itemId", bread).param("unitCode", "ea"), null).path("documents");
        assertThat(documents.valueStream().map(one -> one.path("quantity").decimalValue()).reduce(BigDecimal.ZERO, BigDecimal::add))
            .isEqualByComparingTo("-4");
    }

    private Map<String, Object> forReturn(JsonNode invoice, String supply, String returnId, int amount) {
        Map<String, Object> body = credit(invoice, supply, false);
        body.put("credits", List.of(Map.of("returnId", returnId, "amount", amount)));
        return body;
    }

    @Test
    void badQuestionsAndStrangersAreRefused() throws Exception {
        start();
        String from = month.toString();
        for (Map<String, String> wrong : List.of(Map.of("side", "both", "by", "item"), Map.of("side", "sales", "by", "day"),
            Map.of("side", "sales", "by", "item", "beside", "week"), Map.of("side", "sales", "by", "item", "to", "2001-01-01"))) {
            var request = get("/trade-status").param("projectId", project).param("from", from);
            if (!wrong.containsKey("to")) request.param("to", today.toString());
            wrong.forEach(request::param);
            call(DEMO_OWNER, request, null, 400);
        }
        String other = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", other, other + "@test.local", DEMO_OWNER);
        call(other, asked("/trade-status", "sales").param("by", "item"), null, 403);
        call(other, asked("/trade-status/documents", "sales"), null, 403);
    }

    /** Each grouping's rows and totals are the month totals of the two periods, and one partner's are that partner's. */
    private void addsUp(String side, String partnerless, String now, String before) throws Exception {
        String totals = "sales".equals(side) ? "/sales-invoices/supply-totals" : "/purchase-invoices/supply-totals";
        for (String by : List.of("partner", "item", "partner_item")) {
            JsonNode status = status(side, by);
            won(status.path("supplyAmount"), now);
            won(status.path("earlierSupplyAmount"), before);
            for (String which : List.of("supplyAmount", "earlierSupplyAmount")) {
                boolean early = which.startsWith("earlier");
                assertThat(status.path("rows").valueStream().map(one -> one.path(which).decimalValue()).reduce(BigDecimal.ZERO, BigDecimal::add))
                    .isEqualByComparingTo(ok(get(totals).param("projectId", project)
                        .param("from", status.path(early ? "earlierFrom" : "from").asText())
                        .param("to", status.path(early ? "earlierTo" : "to").asText()), null).path("supplyAmount").decimalValue());
            }
        }
        JsonNode first = status(side, "partner").path("rows").get(0);
        won(first.path("supplyAmount"), partnerless);
        won(ok(get(totals).param("projectId", project).param("partnerId", first.path("partnerId").asText()).param("from", month.toString())
            .param("to", month.plusMonths(1).minusDays(1).toString()), null).path("supplyAmount"), partnerless);
    }

    private void start() throws Exception {
        String tag = id().substring(0, 8);
        project = ok(post("/projects"), Map.of("projectName", "Status " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        month = today.withDayOfMonth(1);
        earlier = month.minusMonths(1);
        ok(put("/billing-profiles/" + project), Map.of("companyName", "Status " + tag, "businessNumber", "123-45-67891"));
        bread = item("SB-" + tag);
        cake = item("SC-" + tag);
    }

    private String item(String code) throws Exception {
        return ok(post("/items"), Map.of("projectId", project, "itemCode", code, "itemName", code, "itemType", "finished_good",
            "unitId", "unit_ea", "lotManageYn", "N")).path("itemId").asText();
    }

    private String partner(String name, boolean customer) throws Exception {
        return ok(post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", customer, "supplier", !customer))
            .path("partnerId").asText();
    }

    /** Ordered, shipped and invoiced on a day; the bread first, and cake when there is a price for it. */
    private JsonNode sell(String customer, LocalDate day, int breads, String price, int cakes, String cakePrice) throws Exception {
        List<Map<String, Object>> lines = cakePrice == null ? List.of(line(bread, breads, price))
            : List.of(line(bread, breads, price), line(cake, cakes, cakePrice));
        JsonNode order = ok(post("/sales-orders"), Map.of("projectId", project, "partnerId", customer, "orderDate", day.toString(), "lines", lines));
        ok(post("/sales-orders/" + order.path("salesOrderId").asText() + "/confirm"), Map.of("expectedVersion", 0));
        List<Map<String, Object>> sent = new java.util.ArrayList<>();
        for (JsonNode one : order.path("lines")) {
            String stock = ok(post("/inventories"), Map.of("projectId", project, "itemId", one.path("itemId").asText(), "quantity",
                one.path("quantity").decimalValue(), "location", id().substring(0, 8))).path("inventoryId").asText();
            sent.add(Map.of("orderLineId", one.path("lineId").asText(), "inventoryId", stock, "quantity", one.path("quantity").decimalValue()));
        }
        String shipment = ok(post("/sales-shipments"), Map.of("salesOrderId", order.path("salesOrderId").asText(), "shippedOn", day.toString(),
            "requestId", id(), "lines", sent)).path("shipmentId").asText();
        return ok(post("/sales-invoices"), Map.of("projectId", project, "partnerId", customer, "shipmentIds", List.of(shipment),
            "issueDate", day.toString(), "taxType", "taxable", "requestId", id()));
    }

    private static Map<String, Object> line(String item, int quantity, String price) {
        return Map.of("itemId", item, "quantity", quantity, "unitPrice", new BigDecimal(price));
    }

    private String receive(int quantity, int price) throws Exception {
        String order = ok(post("/purchase-orders"), Map.of("projectId", project, "supplierName", "Mill",
            "lines", List.of(Map.of("itemId", bread, "quantity", quantity, "unitPrice", price)))).path("purchaseOrderId").asText();
        String line = ok(post("/purchase-orders/" + order + "/order"), null).path("lines").get(0).path("lineId").asText();
        return ok(post("/purchase-orders/" + order + "/receipts"), Map.of("requestId", id(), "lines", List.of(Map.of("lineId", line,
            "quantity", quantity, "location", id().substring(0, 8))))).path("receipts").get(0).path("receiptId").asText();
    }

    private JsonNode bill(String supplier, String receipt, LocalDate day) throws Exception {
        return ok(post("/purchase-invoices"), Map.of("projectId", project, "partnerId", supplier, "receiptIds", List.of(receipt),
            "issueDate", day.toString(), "taxType", "taxable", "requestId", id()));
    }

    private Map<String, Object> credit(JsonNode invoice, String supply, boolean free) {
        Map<String, Object> body = new HashMap<>(Map.of("invoiceId", invoice.path("invoiceId").asText(), "issueDate", today.toString(),
            "lines", List.of(Map.of("invoiceLineId", invoice.path("lines").get(0).path("lineId").asText(), "supplyAmount", new BigDecimal(supply))),
            "reason", "Wrong price", "requestId", id()));
        if (free) body.put("freeReceipts", true);
        return body;
    }

    private MockHttpServletRequestBuilder asked(String path, String side) {
        return get(path).param("projectId", project).param("side", side).param("from", month.toString())
            .param("to", month.plusMonths(1).minusDays(1).toString());
    }

    private JsonNode status(String side, String by) throws Exception {
        return ok(asked("/trade-status", side).param("by", by), null);
    }

    private static JsonNode row(JsonNode status, String item) {
        return status.path("rows").valueStream().filter(one -> item.equals(one.path("itemId").asText())).findFirst().orElseThrow();
    }

    private static void won(JsonNode actual, String expected) {
        assertThat(actual.decimalValue()).isEqualByComparingTo(expected);
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return call(DEMO_OWNER, request, body, 200);
    }

    private JsonNode call(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return mapper.readTree(response.getContentAsString()).path("data");
    }
}
