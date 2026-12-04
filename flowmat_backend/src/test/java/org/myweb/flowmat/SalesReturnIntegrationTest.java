package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
 * Customer returns of shipped stock (docs/architecture/adr/ADR-069-sales-returns.md), in a project of its own: part of a shipment
 * line comes back into its LOT's stock through inventory's receipt, once per request; a return for replacement is left to ship
 * again; a shipment with returns is not cancelled; cancelling a return reverses its receipt. Every stock record keeps quantity =
 * sum of its ledger.
 */
@AutoConfigureMockMvc
class SalesReturnIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void shippedStockComesBackIntoItsLotAndAReplacementShipsAgain() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Returns " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "RT-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "Y"), 200).path("itemId").asText();
        String lot = call(DEMO_OWNER, post("/lots"), Map.of("projectId", project, "itemId", bread, "lotNo", "L-" + tag,
            "expiryDate", today.plusDays(30).toString()), 200).path("lotId").asText();
        String shelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 10,
            "location", "FG-1", "lotId", lot), 200).path("inventoryId").asText();
        String customer = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", customer,
            "orderDate", today.toString(), "lines", List.of(Map.of("itemId", bread, "quantity", 6, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        String orderLine = order.path("lines").get(0).path("lineId").asText();
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        JsonNode shipment = call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", "rt-" + UUID.randomUUID(), "lines", List.of(Map.of("orderLineId", orderLine, "inventoryId", shelf, "quantity", 6))), 200);
        String shipmentLine = shipment.path("lines").get(0).path("lineId").asText();
        assertQuantity(shelf, "4");
        assertEquals("full", call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200).path("shipping").asText());

        // Refused: no reason, before it was shipped, more than left, a viewer.
        call(DEMO_OWNER, post("/sales-returns"), back(shipmentLine, "1", today, null, false), 400);
        call(DEMO_OWNER, post("/sales-returns"), back(shipmentLine, "1", today.minusDays(1), "Torn bag", false), 400);
        call(DEMO_OWNER, post("/sales-returns"), back(shipmentLine, "7", today, "Torn bag", false), 409);
        call(member(project), post("/sales-returns"), back(shipmentLine, "1", today, "Torn bag", false), 403);
        assertQuantity(shelf, "4");

        // 2 came back for good into the same LOT and place, once even when sent again; the order stays shipped in full.
        Map<String, Object> first = back(shipmentLine, "2", today, "Torn bag", false);
        JsonNode returned = call(DEMO_OWNER, post("/sales-returns"), first, 200);
        assertEquals("RT-0001", returned.path("returnNumber").asText());
        assertEquals(shelf, returned.path("inventoryId").asText());
        assertEquals("L-" + tag, returned.path("lotNo").asText());
        call(DEMO_OWNER, post("/sales-returns"), first, 200);
        assertQuantity(shelf, "6");
        assertEquals("full", call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200).path("shipping").asText());

        // 1 came back to be sent again: it is left to ship, and ships.
        JsonNode replaced = call(DEMO_OWNER, post("/sales-returns"), back(shipmentLine, "1", today, "Wrong size", true), 200);
        JsonNode after = call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200);
        assertEquals("partial", after.path("shipping").asText());
        assertDecimal("5", after.path("lines").get(0).path("shippedQuantity"));
        call(DEMO_OWNER, post("/sales-returns"), back(shipmentLine, "4", today, "More", false), 409);

        // A shipment with returns is not cancelled.
        call(DEMO_OWNER, post("/sales-shipments/" + shipment.path("shipmentId").asText() + "/cancel"), Map.of("reason", "Oops"), 409);

        // Cancelling the replaced return gives the stock back to the ledger as it was; a repeat answers it as it is.
        call(DEMO_OWNER, post("/sales-returns/" + replaced.path("returnId").asText() + "/cancel"), Map.of("reason", " "), 400);
        JsonNode cancelled = call(DEMO_OWNER, post("/sales-returns/" + replaced.path("returnId").asText() + "/cancel"),
            Map.of("reason", "Kept it"), 200);
        assertEquals("cancelled", cancelled.path("status").asText());
        call(DEMO_OWNER, post("/sales-returns/" + replaced.path("returnId").asText() + "/cancel"), Map.of("reason", "again"), 200);
        assertQuantity(shelf, "6");
        assertEquals("full", call(DEMO_OWNER, get("/sales-orders/" + orderId), null, 200).path("shipping").asText());

        // Replaced again and the replacement shipped: then that return is not cancelled until the shipment is.
        JsonNode again = call(DEMO_OWNER, post("/sales-returns"), back(shipmentLine, "1", today, "Wrong size", true), 200);
        call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", "rt-" + UUID.randomUUID(), "lines", List.of(Map.of("orderLineId", orderLine, "inventoryId", shelf, "quantity", 1))), 200);
        call(DEMO_OWNER, post("/sales-returns/" + again.path("returnId").asText() + "/cancel"), Map.of("reason", "Kept it"), 409);
        assertEquals(2, call(DEMO_OWNER, get("/sales-returns").param("projectId", project).param("salesOrderId", orderId), null, 200)
            .findValues("status").stream().filter(one -> one.asText().equals("returned")).count());

        // Every record holds the sum of its ledger.
        Integer off = jdbc.queryForObject("select count(*) from inventory i where i.project_id = ? and i.quantity <> "
            + "(select coalesce(sum(t.quantity_delta), 0) from inventory_transaction t where t.inventory_id = i.inventory_id)",
            Integer.class, project);
        assertEquals(0, off);
    }

    private static Map<String, Object> back(String shipmentLineId, String quantity, LocalDate on, String reason, boolean replace) {
        Map<String, Object> body = new HashMap<>();
        body.put("shipmentLineId", shipmentLineId);
        body.put("quantity", new BigDecimal(quantity));
        body.put("returnedOn", on.toString());
        body.put("reason", reason);
        body.put("replace", replace);
        body.put("requestId", "rt-" + UUID.randomUUID());
        return body;
    }

    private void assertQuantity(String inventoryId, String expected) throws Exception {
        assertDecimal(expected, call(DEMO_OWNER, get("/inventories/" + inventoryId), null, 200).path("quantity"));
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
    }

    /** A new viewer of a project. */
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
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
