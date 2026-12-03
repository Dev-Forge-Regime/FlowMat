package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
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
 * Closing a sales order that will not ship in full (docs/architecture/adr/ADR-067-sales-order-close.md), in a project of its own:
 * a closed order keeps its shipments, gives back what it holds, no longer ships, plans or holds, and can be reopened.
 */
@AutoConfigureMockMvc
class SalesOrderCloseIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void aPartlyShippedOrderClosesGivesBackWhatItHoldsAndReopens() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Close " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "CL-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        String shelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 10,
            "location", "A1"), 200).path("inventoryId").asText();
        String customer = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", customer,
            "orderDate", today.toString(), "lines", List.of(Map.of("itemId", bread, "quantity", 8, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        String line = order.path("lines").get(0).path("lineId").asText();
        String path = "/sales-orders/" + orderId;

        // A quote does not close.
        call(DEMO_OWNER, post(path + "/close"), Map.of("expectedVersion", 0, "reason", "no"), 409);
        call(DEMO_OWNER, post(path + "/confirm"), Map.of("expectedVersion", 0), 200);

        // 3 shipped, 2 held; the rest will not be sent.
        call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", "cl-" + UUID.randomUUID(), "lines", List.of(Map.of("orderLineId", line, "inventoryId", shelf, "quantity", 3))), 200);
        call(DEMO_OWNER, post("/sales-order-reservations"), Map.of("salesOrderId", orderId, "requestId", "cl-" + UUID.randomUUID(),
            "lines", List.of(Map.of("orderLineId", line, "inventoryId", shelf, "quantity", 2))), 200);
        assertDecimal("2", call(DEMO_OWNER, get("/inventories/" + shelf), null, 200).path("reservedQuantity"));
        long version = call(DEMO_OWNER, get(path), null, 200).path("version").asLong();

        // Refused: no reason, an old version, a viewer.
        call(DEMO_OWNER, post(path + "/close"), Map.of("expectedVersion", version, "reason", " "), 400);
        call(DEMO_OWNER, post(path + "/close"), Map.of("expectedVersion", version - 1, "reason", "Customer stopped"), 409);
        call(member(project), post(path + "/close"), Map.of("expectedVersion", version, "reason", "Customer stopped"), 403);

        // Closed: its shipment stays, what it held is given back, a repeat answers it as it is.
        JsonNode closed = call(DEMO_OWNER, post(path + "/close"), Map.of("expectedVersion", version, "reason", "Customer stopped"), 200);
        assertEquals("closed", closed.path("status").asText());
        assertEquals("Customer stopped", closed.path("closeReason").asText());
        assertEquals("partial", closed.path("shipping").asText());
        assertEquals(0, closed.path("lines").get(0).path("reservations").size());
        call(DEMO_OWNER, post(path + "/close"), Map.of("expectedVersion", closed.path("version").asLong(), "reason", "again"), 200);
        JsonNode stock = call(DEMO_OWNER, get("/inventories/" + shelf), null, 200);
        assertDecimal("7", stock.path("quantity"));
        assertDecimal("0", stock.path("reservedQuantity"));

        // It no longer ships, holds or asks to be planned; the list finds it by status.
        call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", "cl-" + UUID.randomUUID(), "lines", List.of(Map.of("orderLineId", line, "inventoryId", shelf, "quantity", 1))), 409);
        call(DEMO_OWNER, post("/sales-order-reservations"), Map.of("salesOrderId", orderId, "requestId", "cl-" + UUID.randomUUID(),
            "lines", List.of(Map.of("orderLineId", line, "inventoryId", shelf, "quantity", 1))), 409);
        assertEquals(0, call(DEMO_OWNER, get("/sales-order-plan-suggestions").param("projectId", project), null, 200).size());
        assertEquals(1, call(DEMO_OWNER, get("/sales-orders").param("projectId", project).param("status", "closed"), null, 200).size());

        // Reopened: confirmed again, and the rest ships.
        JsonNode reopened = call(DEMO_OWNER, post(path + "/reopen"), Map.of("expectedVersion", closed.path("version").asLong()), 200);
        assertEquals("confirmed", reopened.path("status").asText());
        assertEquals(true, reopened.path("closeReason").isNull());
        call(DEMO_OWNER, post(path + "/reopen"), Map.of("expectedVersion", reopened.path("version").asLong()), 200);
        call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", "cl-" + UUID.randomUUID(), "lines", List.of(Map.of("orderLineId", line, "inventoryId", shelf, "quantity", 5))), 200);
        assertEquals("full", call(DEMO_OWNER, get(path), null, 200).path("shipping").asText());

        // Every record holds the sums of its ledger.
        Integer off = jdbc.queryForObject("select count(*) from inventory i where i.project_id = ? and (i.quantity <> "
            + "(select coalesce(sum(t.quantity_delta), 0) from inventory_transaction t where t.inventory_id = i.inventory_id) "
            + "or coalesce(i.reserved_quantity, 0) <> "
            + "(select coalesce(sum(t.reserved_delta), 0) from inventory_transaction t where t.inventory_id = i.inventory_id))",
            Integer.class, project);
        assertEquals(0, off);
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
