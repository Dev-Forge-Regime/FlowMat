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
 * Following up money past due (docs/architecture/adr/ADR-113-overdue-follow-up.md): who is listed, what a promise is held against,
 * and that recording one moves no money.
 */
@AutoConfigureMockMvc
class OverdueFollowUpIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    private String project;
    private LocalDate today;
    private String stock;
    private String bread;

    @Test
    void aPromiseIsBrokenUntilThatMuchIsPaid() throws Exception {
        start();
        String bakery = customer("Bakery");
        String cafe = customer("Cafe");
        JsonNode old = invoice(bakery, 10, 60);
        invoice(cafe, 30, 50);
        invoice(bakery, 1, 10); // not due yet
        JsonNode listed = overdue();
        assertThat(listed.findValuesAsText("partnerName")).containsExactly("Cafe", "Bakery");
        assertThat(listed.get(1).path("pastDueAmount").decimalValue()).isEqualByComparingTo("11000");
        assertThat(listed.get(1).path("pastDueInvoices").asInt()).isEqualTo(1);
        assertThat(listed.get(1).path("lastContact").isNull()).isTrue();

        // Promised 5,000 of 11,000 by yesterday: broken, and first. 4,000 is not enough, 5,000 is.
        Map<String, Object> asked = contact(bakery, today.minusDays(3), today.minusDays(1), "5000");
        JsonNode recorded = send(post("/collection-contacts"), asked);
        assertThat(recorded.path("pastDueAmount").decimalValue()).isEqualByComparingTo("11000");
        assertThat(send(post("/collection-contacts"), asked).path("contactId")).isEqualTo(recorded.path("contactId"));
        assertThat(overdue().get(0).path("partnerName").asText()).isEqualTo("Bakery");
        assertThat(overdue().get(0).path("promiseBroken").asBoolean()).isTrue();
        assertThat(brokenToday()).isEqualTo(1);
        // Asked again with no answer: the last contact is that one, the broken promise stays.
        JsonNode silent = send(post("/collection-contacts"), contact(bakery, today, null, null));
        assertThat(overdue().get(0).path("lastContact").path("contactId")).isEqualTo(silent.path("contactId"));
        assertThat(overdue().get(0).path("lastPromise").path("contactId")).isEqualTo(recorded.path("contactId"));
        assertThat(overdue().get(0).path("promiseBroken").asBoolean()).isTrue();
        assertThat(brokenToday()).isEqualTo(1);
        pay(bakery, old, "4000");
        assertThat(brokenToday()).isEqualTo(1);
        pay(bakery, old, "1000");
        assertThat(brokenToday()).isZero();
        assertThat(overdue().get(1).path("pastDueAmount").decimalValue()).isEqualByComparingTo("6000");

        // A newer promise, for today, replaces it and still holds. Taking it back brings the one before it.
        JsonNode second = send(post("/collection-contacts"), contact(bakery, today, today, null));
        assertThat(second.path("promisedAmount").decimalValue()).isEqualByComparingTo("6000");
        assertThat(brokenToday()).isZero();
        String cancel = "/collection-contacts/" + second.path("contactId").asText() + "/cancel";
        assertThat(status(DEMO_OWNER, post(cancel).contentType(MediaType.APPLICATION_JSON).content("{}"))).isEqualTo(400);
        send(post(cancel), Map.of("reason", "Wrong customer"));
        send(post(cancel), Map.of("reason", "Again"));
        assertThat(overdue().get(1).path("lastPromise").path("contactId")).isEqualTo(recorded.path("contactId"));
        JsonNode history = send(get("/collection-contacts").param("projectId", project).param("partnerId", bakery), null);
        assertThat(history).hasSize(3);
        assertThat(history.get(0).path("cancelReason").asText()).isEqualTo("Wrong customer");

        // Paid in full, the customer leaves the list.
        pay(bakery, old, "6000");
        assertThat(overdue().findValuesAsText("partnerName")).containsExactly("Cafe");
    }

    @Test
    void whatCannotBeTrueIsRefused() throws Exception {
        start();
        String bakery = customer("Bakery");
        // Asked before anything is late is fine; a promise then has nothing to hold.
        send(post("/collection-contacts"), contact(bakery, today, null, null));
        refused(409, contact(bakery, today, today, "100"));
        invoice(bakery, 10, 60);
        refused(400, contact(bakery, today.plusDays(1), null, null));
        refused(400, contact(bakery, today, today.minusDays(1), null));
        refused(400, contact(bakery, today, today, "11001"));
        refused(400, contact(bakery, today, today, "10.5"));
        refused(400, contact(bakery, today, null, "100"));
        refused(400, contact("nobody", today, null, null));
        Map<String, Object> method = contact(bakery, today, null, null);
        method.put("method", "pigeon");
        refused(400, method);
        assertThat(jdbc.queryForObject("select count(*) from collection_contact where project_id = ?", Integer.class, project)).isEqualTo(1);

        String viewer = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", viewer, viewer + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)", id(), project, viewer, "viewer");
        assertThat(status(viewer, get("/overdue-customers").param("projectId", project))).isEqualTo(200);
        assertThat(status(viewer, post("/collection-contacts").contentType(MediaType.APPLICATION_JSON)
            .content(mapper.writeValueAsBytes(contact(bakery, today, null, null))))).isEqualTo(403);
    }

    private void start() throws Exception {
        String tag = id().substring(0, 8);
        project = send(post("/projects"), Map.of("projectName", "Overdue " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        send(put("/billing-profiles/" + project), Map.of("companyName", "Overdue " + tag, "businessNumber", "123-45-67891"));
        bread = send(post("/items"), Map.of("projectId", project, "itemCode", "OF-" + tag, "itemName", "bread", "itemType", "raw_material",
            "unitId", "unit_kg")).path("itemId").asText();
        stock = send(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 100, "location", "FG"))
            .path("inventoryId").asText();
    }

    private String customer(String name) throws Exception {
        return send(post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", true, "paymentTermsDays", 30))
            .path("partnerId").asText();
    }

    /** {@code quantity} at 1,000 and 10% tax, issued so many days ago on 30 days. */
    private JsonNode invoice(String partner, int quantity, int daysAgo) throws Exception {
        String day = today.minusDays(daysAgo).toString();
        JsonNode order = send(post("/sales-orders"), Map.of("projectId", project, "partnerId", partner, "orderDate", day,
            "lines", List.of(Map.of("itemId", bread, "quantity", quantity, "unitPrice", 1000))));
        String orderId = order.path("salesOrderId").asText();
        send(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0));
        String shipment = send(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", day, "requestId", id(), "lines",
            List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(), "inventoryId", stock, "quantity", quantity))))
            .path("shipmentId").asText();
        return send(post("/sales-invoices"), Map.of("projectId", project, "partnerId", partner, "shipmentIds", List.of(shipment),
            "issueDate", day, "taxType", "taxable", "requestId", id()));
    }

    private void pay(String partner, JsonNode invoice, String amount) throws Exception {
        send(post("/customer-payments"), Map.of("projectId", project, "partnerId", partner, "receivedOn", today.toString(),
            "amount", new BigDecimal(amount), "method", "bank_transfer", "requestId", id(), "allocations",
            List.of(Map.of("invoiceId", invoice.path("invoiceId").asText(), "amount", new BigDecimal(amount)))));
    }

    private Map<String, Object> contact(String partner, LocalDate on, LocalDate promisedOn, String promised) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", partner, "contactedOn", on.toString(),
            "method", "phone", "note", "Will pay", "requestId", id()));
        body.put("promisedOn", promisedOn == null ? null : promisedOn.toString());
        body.put("promisedAmount", promised == null ? null : new BigDecimal(promised));
        return body;
    }

    private JsonNode overdue() throws Exception {
        return send(get("/overdue-customers").param("projectId", project), null);
    }

    private int brokenToday() throws Exception {
        return send(get("/today-work").param("projectId", project), null).path("brokenPromises").asInt();
    }

    private void refused(int expected, Map<String, Object> body) throws Exception {
        assertThat(status(DEMO_OWNER, post("/collection-contacts").contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body))))
            .as(body.toString()).isEqualTo(expected);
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
