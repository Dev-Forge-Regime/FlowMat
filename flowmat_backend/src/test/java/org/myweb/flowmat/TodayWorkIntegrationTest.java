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
 * The day's work (docs/architecture/adr/ADR-111-today-work.md): each document is listed on the day it needs someone and leaves the
 * list once that is done, without anything being written by reading it.
 */
@AutoConfigureMockMvc
class TodayWorkIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    private String project;
    private LocalDate today;
    private String bread;

    @Test
    void sellingMovesFromShippingToInvoicingToCollecting() throws Exception {
        start();
        String bakery = partner("Bakery", true);
        String stock = send(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 100, "location", "FG"))
            .path("inventoryId").asText();
        JsonNode due = order(bakery, today, 10);
        order(bakery, today.plusDays(1), 3);
        send(post("/sales-orders"), sale(bakery, today, 5)); // a quote

        group("toShip", 1, "10000", due.path("orderNumber").asText());
        group("toInvoice", 0, "0");

        // Part of it leaves: the rest is still to ship, what left is to invoice.
        String part = ship(due, stock, 4, today.minusDays(40));
        group("toShip", 1, "6000", due.path("orderNumber").asText());
        group("toInvoice", 1, "4000", "SH-0001");
        ship(due, stock, 6, today);
        group("toShip", 0, "0");
        group("toInvoice", 2, "10000", "SH-0001", "SH-0002");

        // Invoiced forty days ago on thirty days: ten days late. A part payment leaves the rest, a full one nothing.
        JsonNode invoice = send(post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery, "shipmentIds", List.of(part),
            "issueDate", today.minusDays(40).toString(), "taxType", "taxable", "requestId", id()));
        group("toInvoice", 1, "6000", "SH-0002");
        group("toCollect", 1, "4400", "INV-0001");
        assertThat(work().path("toCollect").path("rows").get(0).path("date").asText()).isEqualTo(today.minusDays(10).toString());
        receive(bakery, invoice, "1400");
        group("toCollect", 1, "3000", "INV-0001");
        receive(bakery, invoice, "3000");
        group("toCollect", 0, "0");
    }

    @Test
    void buyingIsLateUntilItArrivesAndPaidWithinAWeek() throws Exception {
        start();
        String mill = partner("Mill", false);
        JsonNode late = purchase(today.minusDays(1), 10, 800);
        purchase(today, 1, 800);
        purchase(today.minusDays(3), 2, null);
        JsonNode lateGroup = group("lateDeliveries", 2, "8000", "PO-0003", "PO-0001");
        assertThat(lateGroup.path("unpricedLines").asInt()).isEqualTo(1);

        JsonNode received = send(post("/purchase-orders/" + late.path("purchaseOrderId").asText() + "/receipts"), Map.of("requestId", id(),
            "lines", List.of(Map.of("lineId", late.path("lines").get(0).path("lineId").asText(), "quantity", 10, "location", "RM"))));
        group("lateDeliveries", 1, "0", "PO-0003");

        // Due in thirty days: on the list from seven days before.
        String receipt = received.path("receipts").get(0).path("receiptId").asText();
        JsonNode early = bill(mill, receipt, today.minusDays(22));
        group("toPay", 0, "0");
        send(post("/purchase-invoices/" + early.path("invoiceId").asText() + "/cancel"), Map.of("reason", "Wrong day"));
        bill(mill, receipt, today.minusDays(23));
        group("toPay", 1, "8800", "PIN-0002");
        send(post("/supplier-payments"), Map.of("projectId", project, "partnerId", mill, "paidOn", today.toString(),
            "amount", new BigDecimal("8800"), "method", "bank_transfer", "requestId", id()));
        group("toPay", 0, "0");
    }

    @Test
    void onlyReadersOfAProjectWithErpSeeIt() throws Exception {
        start();
        String other = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", other, other + "@test.local", DEMO_OWNER);
        assertThat(status(other, get("/today-work").param("projectId", project))).isIn(403, 404);
        assertThat(status(DEMO_OWNER, get("/today-work"))).isEqualTo(400);
        long version = send(get("/projects/" + project + "/edition"), null).path("version").asLong();
        send(put("/projects/" + project + "/edition"), Map.of("erp", false, "mes", true, "flow", true, "expectedVersion", version));
        assertThat(status(DEMO_OWNER, get("/today-work").param("projectId", project))).isEqualTo(403);
    }

    private void start() throws Exception {
        String tag = id().substring(0, 8);
        project = send(post("/projects"), Map.of("projectName", "Today " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        send(put("/billing-profiles/" + project), Map.of("companyName", "Today " + tag, "businessNumber", "123-45-67891"));
        bread = send(post("/items"), Map.of("projectId", project, "itemCode", "TW-" + tag, "itemName", "bread", "itemType", "raw_material",
            "unitId", "unit_kg")).path("itemId").asText();
    }

    private String partner(String name, boolean customer) throws Exception {
        return send(post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", customer, "supplier", !customer,
            "paymentTermsDays", 30)).path("partnerId").asText();
    }

    private Map<String, Object> sale(String partner, LocalDate due, int quantity) {
        return Map.of("projectId", project, "partnerId", partner, "orderDate", today.minusDays(45).toString(), "dueDate", due.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", quantity, "unitPrice", 1000)));
    }

    private JsonNode order(String partner, LocalDate due, int quantity) throws Exception {
        JsonNode quote = send(post("/sales-orders"), sale(partner, due, quantity));
        return send(post("/sales-orders/" + quote.path("salesOrderId").asText() + "/confirm"), Map.of("expectedVersion", 0));
    }

    private String ship(JsonNode order, String stock, int quantity, LocalDate on) throws Exception {
        return send(post("/sales-shipments"), Map.of("salesOrderId", order.path("salesOrderId").asText(), "shippedOn", on.toString(),
            "requestId", id(), "lines", List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(),
                "inventoryId", stock, "quantity", quantity)))).path("shipmentId").asText();
    }

    private void receive(String partner, JsonNode invoice, String amount) throws Exception {
        send(post("/customer-payments"), Map.of("projectId", project, "partnerId", partner, "receivedOn", today.toString(),
            "amount", new BigDecimal(amount), "method", "bank_transfer", "requestId", id(), "allocations",
            List.of(Map.of("invoiceId", invoice.path("invoiceId").asText(), "amount", new BigDecimal(amount)))));
    }

    private JsonNode purchase(LocalDate expected, int quantity, Integer price) throws Exception {
        Map<String, Object> line = new HashMap<>(Map.of("itemId", bread, "quantity", quantity));
        if (price != null) {
            line.put("unitPrice", price);
        }
        JsonNode draft = send(post("/purchase-orders"), Map.of("projectId", project, "supplierName", "Mill",
            "expectedDate", expected.toString(), "lines", List.of(line)));
        return send(post("/purchase-orders/" + draft.path("purchaseOrderId").asText() + "/order"), null);
    }

    private JsonNode bill(String supplier, String receipt, LocalDate on) throws Exception {
        return send(post("/purchase-invoices"), Map.of("projectId", project, "partnerId", supplier, "receiptIds", List.of(receipt),
            "issueDate", on.toString(), "taxType", "taxable", "requestId", id()));
    }

    private JsonNode work() throws Exception {
        return send(get("/today-work").param("projectId", project), null);
    }

    private JsonNode group(String name, int count, String amount, String... numbers) throws Exception {
        JsonNode group = work().path(name);
        assertThat(group.path("count").asInt()).as(name).isEqualTo(count);
        assertThat(group.path("amount").decimalValue()).as(name).isEqualByComparingTo(amount);
        assertThat(group.path("rows").findValuesAsText("number")).as(name).containsExactly(numbers);
        return group;
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private int status(String user, MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(user))).andReturn().getResponse().getStatus();
    }

    private JsonNode send(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        }
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertThat(response.getStatus()).as(parsed.path("message").asText()).isEqualTo(200);
        return parsed.path("data");
    }
}
