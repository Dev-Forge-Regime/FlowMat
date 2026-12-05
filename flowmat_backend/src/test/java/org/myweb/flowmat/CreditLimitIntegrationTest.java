package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * A customer's credit limit (docs/architecture/adr/ADR-071-credit-limit.md), in a project of its own: what it owes, what was shipped
 * but not invoiced and what is still to ship all count, with tax, and a quote that would go over is confirmed only with a reason.
 */
@AutoConfigureMockMvc
class CreditLimitIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void aQuoteThatWouldGoOverTheLimitIsConfirmedOnlyWithAReason() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(post("/projects"), Map.of("projectName", "Credit " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        call(put("/billing-profiles/" + project), profile(tag), 200);
        String bread = call(post("/items"), Map.of("projectId", project, "itemCode", "CR-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        String shelf = call(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 100, "location", "A1"), 200)
            .path("inventoryId").asText();

        // The limit is whole won from 0, or none.
        call(post("/partners"), customer(project, "Bad " + tag, new BigDecimal("-1")), 400);
        call(post("/partners"), customer(project, "Bad " + tag, new BigDecimal("10.5")), 400);
        JsonNode bakery = call(post("/partners"), customer(project, "Bakery " + tag, new BigDecimal("30000")), 200);
        assertDecimal("30000", bakery.path("creditLimit"));
        String bakeryId = bakery.path("partnerId").asText();
        String cafe = call(post("/partners"), customer(project, "Cafe " + tag, null), 200).path("partnerId").asText();
        // The CSV has no limit column; updating the customer from a file keeps the limit set here.
        Map<String, Object> row = new HashMap<>();
        row.put("partnerName", "Bakery " + tag);
        row.put("phone", "02-123-4567");
        JsonNode imported = call(post("/partners/import"), Map.of("projectId", project, "dryRun", false, "rows", List.of(row)), 200);
        assertEquals(1, imported.path("updated").asInt());
        assertDecimal("30000", call(get("/partners/" + bakeryId), null, 200).path("creditLimit"));

        // 10 at 1,000 is 11,000 with tax: under the limit, confirmed with nothing more.
        JsonNode first = quote(project, bakeryId, bread, 10, today);
        String firstId = first.path("salesOrderId").asText();
        JsonNode check = call(get("/sales-orders/" + firstId + "/credit"), null, 200);
        assertDecimal("30000", check.path("creditLimit"));
        assertDecimal("11000", check.path("thisOrder"));
        assertDecimal("11000", check.path("total"));
        assertEquals(false, check.path("over").asBoolean());
        JsonNode confirmed = call(post("/sales-orders/" + firstId + "/confirm"), Map.of("expectedVersion", 0), 200);
        assertTrue(confirmed.path("creditOverrideReason").isNull());

        // 6 shipped and invoiced (6,600), 1,100 paid: 5,500 owed; 4 still to ship is 4,400.
        String shipment = call(post("/sales-shipments"), Map.of("salesOrderId", firstId, "shippedOn", today.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId",
                first.path("lines").get(0).path("lineId").asText(), "inventoryId", shelf, "quantity", 6))), 200).path("shipmentId").asText();
        String second = quote(project, bakeryId, bread, 20, today).path("salesOrderId").asText();
        // Shipped but not invoiced counts too.
        assertDecimal("6600", call(get("/sales-orders/" + second + "/credit"), null, 200).path("owed"));
        call(post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakeryId, "shipmentIds", List.of(shipment),
            "issueDate", today.toString(), "taxType", "taxable", "requestId", UUID.randomUUID().toString()), 200);
        call(post("/customer-payments"), Map.of("projectId", project, "partnerId", bakeryId, "receivedOn", today.toString(),
            "amount", new BigDecimal("1100"), "method", "bank_transfer", "allocations", List.of(),
            "requestId", UUID.randomUUID().toString()), 200);

        // 20 more is 22,000: 5,500 + 4,400 + 22,000 = 31,900 is over 30,000.
        check = call(get("/sales-orders/" + second + "/credit"), null, 200);
        assertDecimal("5500", check.path("owed"));
        assertDecimal("4400", check.path("openOrders"));
        assertDecimal("22000", check.path("thisOrder"));
        assertDecimal("31900", check.path("total"));
        assertEquals(true, check.path("over").asBoolean());

        // Refused without saying it is over the limit, and without a reason.
        call(post("/sales-orders/" + second + "/confirm"), Map.of("expectedVersion", 0), 409);
        call(post("/sales-orders/" + second + "/confirm"), Map.of("expectedVersion", 0, "reason", "Known customer"), 409);
        call(post("/sales-orders/" + second + "/confirm"), Map.of("expectedVersion", 0, "overCreditLimit", true, "reason", " "), 409);
        assertEquals("quote", call(get("/sales-orders/" + second), null, 200).path("status").asText());

        // Confirmed over the limit with a reason, which the order keeps; a repeat answers it as it is.
        JsonNode over = call(post("/sales-orders/" + second + "/confirm"),
            Map.of("expectedVersion", 0, "overCreditLimit", true, "reason", "Paying on Friday"), 200);
        assertEquals("confirmed", over.path("status").asText());
        assertEquals("Paying on Friday", over.path("creditOverrideReason").asText());
        assertEquals(DEMO_OWNER, over.path("creditOverrideBy").asText());
        call(post("/sales-orders/" + second + "/confirm"), Map.of("expectedVersion", over.path("version").asLong()), 200);

        // 한도를 넘긴 고객에게 출하하려면 이유가 있어야 하고, 출하가 그 이유를 남긴다(ADR-074).
        // 첫 수주의 남은 4는 4,400, 둘째 수주는 22,000, 받을 돈 5,500: 31,900이 30,000을 넘는다.
        JsonNode standing = call(get("/sales-orders/" + firstId + "/credit"), null, 200);
        assertDecimal("4400", standing.path("thisOrder"));
        assertDecimal("31900", standing.path("total"));
        Map<String, Object> ship = new HashMap<>(Map.of("salesOrderId", firstId, "shippedOn", today.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId",
                first.path("lines").get(0).path("lineId").asText(), "inventoryId", shelf, "quantity", 2))));
        call(post("/sales-shipments"), ship, 409);
        ship.put("overCreditLimit", true);
        call(post("/sales-shipments"), ship, 409);
        ship.put("creditReason", "Paid by cheque today");
        JsonNode overShip = call(post("/sales-shipments"), ship, 200);
        assertEquals("Paid by cheque today", overShip.path("creditOverrideReason").asText());
        assertEquals(DEMO_OWNER, overShip.path("creditOverrideBy").asText());

        // A customer with no limit is never over.
        String cafeQuote = quote(project, cafe, bread, 90, today).path("salesOrderId").asText();
        check = call(get("/sales-orders/" + cafeQuote + "/credit"), null, 200);
        assertTrue(check.path("creditLimit").isNull());
        assertEquals(false, check.path("over").asBoolean());
        call(post("/sales-orders/" + cafeQuote + "/confirm"), Map.of("expectedVersion", 0), 200);
    }

    private JsonNode quote(String project, String partner, String item, int quantity, LocalDate on) throws Exception {
        return call(post("/sales-orders"), Map.of("projectId", project, "partnerId", partner, "orderDate", on.toString(),
            "lines", List.of(Map.of("itemId", item, "quantity", quantity, "unitPrice", 1000))), 200);
    }

    private static Map<String, Object> customer(String project, String name, BigDecimal creditLimit) {
        Map<String, Object> body = new HashMap<>();
        body.put("projectId", project);
        body.put("partnerName", name);
        body.put("customer", true);
        body.put("creditLimit", creditLimit);
        return body;
    }

    private static Map<String, Object> profile(String tag) {
        Map<String, Object> body = new HashMap<>();
        body.put("companyName", "Mill Works " + tag);
        body.put("businessNumber", "123-45-67891");
        body.put("representative", "Lee");
        body.put("expectedVersion", null);
        return body;
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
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
