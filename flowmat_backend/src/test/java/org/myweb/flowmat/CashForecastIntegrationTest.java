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
 * The cash forecast (docs/architecture/adr/ADR-112-cash-forecast.md): the same money moves from ordered to shipped or received to
 * invoiced to paid and is counted once all the way.
 */
@AutoConfigureMockMvc
class CashForecastIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    private String project;
    private LocalDate today;
    private String bread;

    @Test
    void aSaleIsCountedOnceFromOrderToPayment() throws Exception {
        start();
        String bakery = partner("Bakery", true, 30);
        String stock = send(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 100, "location", "FG"))
            .path("inventoryId").asText();
        JsonNode order = order(bakery, today.plusDays(3), 10);
        order(bakery, null, 2);
        order(bakery, today.plusDays(60), 1);
        // Due 30 days after it ships in 3: day 33, the fifth week. The one with no day is apart, and day 90 is after eight weeks.
        flow(forecast().path("weeks").get(4).path("flow"), "0", "11000", "0", "0");
        flow(forecast().path("undated"), "0", "2200", "0", "0");
        flow(forecast().path("later"), "0", "1100", "0", "0");

        String shipment = send(post("/sales-shipments"), Map.of("salesOrderId", order.path("salesOrderId").asText(), "shippedOn", today.toString(),
            "requestId", id(), "lines", List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(),
                "inventoryId", stock, "quantity", 4)))).path("shipmentId").asText();
        flow(forecast().path("weeks").get(4).path("flow"), "0", "11000", "0", "0");
        JsonNode invoice = send(post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery, "shipmentIds", List.of(shipment),
            "issueDate", today.toString(), "taxType", "taxable", "requestId", id()));
        flow(forecast().path("weeks").get(4).path("flow"), "4400", "6600", "0", "0");

        // Money on no invoice is told apart; on the invoice, it has come in.
        JsonNode payment = send(post("/customer-payments"), Map.of("projectId", project, "partnerId", bakery, "receivedOn", today.toString(),
            "amount", 4400, "method", "bank_transfer", "requestId", id(), "allocations", List.of()));
        assertThat(forecast().path("unappliedIn").decimalValue()).isEqualByComparingTo("4400");
        flow(forecast().path("weeks").get(4).path("flow"), "4400", "6600", "0", "0");
        send(post("/customer-payments/" + payment.path("paymentId").asText() + "/allocations"), Map.of("requestId", id(), "allocations",
            List.of(Map.of("invoiceId", invoice.path("invoiceId").asText(), "amount", 4400))));
        assertThat(forecast().path("unappliedIn").decimalValue()).isEqualByComparingTo("0");
        flow(forecast().path("weeks").get(4).path("flow"), "0", "6600", "0", "0");
    }

    @Test
    void aPurchaseIsCountedOnceFromOrderToBill() throws Exception {
        start();
        String mill = partner("Mill", false, 10);
        JsonNode order = purchase(today.plusDays(10), 10, 800);
        purchase(today.plusDays(1), 1, null);
        // Expected in 10 days and due 10 after that: the third week.
        flow(forecast().path("weeks").get(2).path("flow"), "0", "0", "0", "8800");
        assertThat(forecast().path("unpricedLines").asInt()).isEqualTo(1);

        JsonNode received = send(post("/purchase-orders/" + order.path("purchaseOrderId").asText() + "/receipts"), Map.of("requestId", id(),
            "lines", List.of(Map.of("lineId", order.path("lines").get(0).path("lineId").asText(), "quantity", 10, "location", "RM"))));
        flow(forecast().path("weeks").get(2).path("flow"), "0", "0", "0", "0");
        flow(forecast().path("weeks").get(1).path("flow"), "0", "0", "0", "8800");
        send(post("/purchase-invoices"), Map.of("projectId", project, "partnerId", mill, "receiptIds",
            List.of(received.path("receipts").get(0).path("receiptId").asText()), "issueDate", today.minusDays(11).toString(),
            "taxType", "taxable", "requestId", id()));
        flow(forecast().path("weeks").get(1).path("flow"), "0", "0", "0", "0");
        flow(forecast().path("overdue"), "0", "0", "8800", "0");

        // An order already late can come today at the earliest.
        purchase(today.minusDays(5), 1, 1000);
        flow(forecast().path("weeks").get(1).path("flow"), "0", "0", "0", "1100");
    }

    @Test
    void theWeeksAreChosenAndReadersOnly() throws Exception {
        start();
        JsonNode weeks = send(get("/cash-forecast").param("projectId", project).param("weeks", "2"), null).path("weeks");
        assertThat(weeks).hasSize(2);
        assertThat(weeks.get(1).path("from").asText()).isEqualTo(today.plusDays(7).toString());
        assertThat(weeks.get(1).path("to").asText()).isEqualTo(today.plusDays(13).toString());
        assertThat(status(DEMO_OWNER, get("/cash-forecast").param("projectId", project).param("weeks", "27"))).isEqualTo(400);
        assertThat(status(DEMO_OWNER, get("/cash-forecast"))).isEqualTo(400);
        String other = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", other, other + "@test.local", DEMO_OWNER);
        assertThat(status(other, get("/cash-forecast").param("projectId", project))).isIn(403, 404);
    }

    private void start() throws Exception {
        String tag = id().substring(0, 8);
        project = send(post("/projects"), Map.of("projectName", "Cash " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        send(put("/billing-profiles/" + project), Map.of("companyName", "Cash " + tag, "businessNumber", "123-45-67891"));
        bread = send(post("/items"), Map.of("projectId", project, "itemCode", "CF-" + tag, "itemName", "bread", "itemType", "raw_material",
            "unitId", "unit_kg")).path("itemId").asText();
    }

    private String partner(String name, boolean customer, int terms) throws Exception {
        return send(post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", customer, "supplier", !customer,
            "paymentTermsDays", terms)).path("partnerId").asText();
    }

    private JsonNode order(String partner, LocalDate due, int quantity) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", partner, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", quantity, "unitPrice", 1000))));
        if (due != null) {
            body.put("dueDate", due.toString());
        }
        JsonNode quote = send(post("/sales-orders"), body);
        return send(post("/sales-orders/" + quote.path("salesOrderId").asText() + "/confirm"), Map.of("expectedVersion", 0));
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

    private JsonNode forecast() throws Exception {
        return send(get("/cash-forecast").param("projectId", project), null);
    }

    private static void flow(JsonNode flow, String invoicedIn, String estimatedIn, String invoicedOut, String estimatedOut) {
        assertThat(List.of(flow.path("invoicedIn").decimalValue(), flow.path("estimatedIn").decimalValue(),
            flow.path("invoicedOut").decimalValue(), flow.path("estimatedOut").decimalValue()))
            .usingElementComparator(BigDecimal::compareTo)
            .containsExactly(new BigDecimal(invoicedIn), new BigDecimal(estimatedIn), new BigDecimal(invoicedOut), new BigDecimal(estimatedOut));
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
