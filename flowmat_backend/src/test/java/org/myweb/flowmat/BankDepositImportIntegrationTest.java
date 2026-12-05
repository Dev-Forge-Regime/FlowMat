package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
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
 * Bank statement deposits as customer payments (docs/architecture/adr/ADR-073-bank-deposits.md), in a project of its own: rows
 * are matched by the depositor's name or chosen, checked without recording, recorded onto the invoices falling due first, and
 * the same file sent again records nothing twice.
 */
@AutoConfigureMockMvc
class BankDepositImportIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void depositsAreMatchedCheckedAndRecordedOnce() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Bank " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        Map<String, Object> profile = new HashMap<>(Map.of("companyName", "Mill " + tag, "businessNumber", "123-45-67891",
            "representative", "Lee"));
        profile.put("expectedVersion", null);
        call(DEMO_OWNER, put("/billing-profiles/" + project), profile, 200);
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "BK-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        String shelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 50,
            "location", "A1"), 200).path("inventoryId").asText();
        String bakery = customer(project, "(주)Bakery " + tag);
        String cafeOne = customer(project, "Cafe " + tag + " One");
        customer(project, "Cafe " + tag + " Two");

        // The bakery owes one invoice of 11,000.
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery,
            "orderDate", today.toString(), "lines", List.of(Map.of("itemId", bread, "quantity", 10, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        String shipment = call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId",
                order.path("lines").get(0).path("lineId").asText(), "inventoryId", shelf, "quantity", 10))), 200).path("shipmentId").asText();
        call(DEMO_OWNER, post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery, "shipmentIds", List.of(shipment),
            "issueDate", today.toString(), "taxType", "taxable", "requestId", UUID.randomUUID().toString()), 200);

        String dotted = today.format(DateTimeFormatter.ofPattern("yyyy.MM.dd"));
        List<Map<String, Object>> rows = new ArrayList<>();
        rows.add(row(dotted + " 10:22", "5,000", "BAKERY " + tag, null, null));  // the name without (주): matched
        rows.add(row(dotted, "3000", "Cafe " + tag, null, null));                // part of two names: ambiguous
        rows.add(row(dotted, "1000", "Nobody", null, null));                     // no customer
        rows.add(row("someday", "100", "BAKERY " + tag, null, null));             // the date cannot be read
        rows.add(row(dotted, "2000", "Cafe " + tag, null, cafeOne));             // chosen on the screen
        rows.add(row(dotted + " 10:22", "5,000", "BAKERY " + tag, null, null));  // the same deposit again: a second one

        // Checked only: three matched, nothing recorded.
        JsonNode check = call(DEMO_OWNER, post("/customer-payments/bank-import"), Map.of("projectId", project, "dryRun", true,
            "rows", rows), 200);
        assertEquals(3, check.path("matched").asInt());
        assertEquals(2, check.path("unmatched").asInt());
        assertEquals(1, check.path("errors").asInt());
        assertEquals(List.of("match", "ambiguous", "unmatched", "error", "match", "match"), statuses(check));
        assertEquals(2, check.path("rows").get(1).path("candidates").size());
        assertEquals(bakery, check.path("rows").get(0).path("partnerId").asText());
        assertEquals(0, call(DEMO_OWNER, get("/customer-payments").param("projectId", project), null, 200).size());

        // A viewer cannot.
        call(member(project), post("/customer-payments/bank-import"), Map.of("projectId", project, "dryRun", true, "rows", rows), 403);

        // Recorded: three payments; the bakery's two pay its invoice down to 1,000.
        JsonNode done = call(DEMO_OWNER, post("/customer-payments/bank-import"), Map.of("projectId", project, "dryRun", false,
            "rows", rows), 200);
        assertEquals(3, done.path("recorded").asInt());
        assertEquals(List.of("recorded", "ambiguous", "unmatched", "error", "recorded", "recorded"), statuses(done));
        JsonNode list = call(DEMO_OWNER, get("/customer-payments").param("projectId", project), null, 200);
        assertEquals(3, list.size());
        JsonNode owed = null;
        for (JsonNode one : call(DEMO_OWNER, get("/receivables").param("projectId", project), null, 200)) {
            if (one.path("partnerId").asText().equals(bakery)) owed = one;
        }
        assertDecimal("1000", owed.path("balance"));

        // The same file again records nothing more.
        JsonNode again = call(DEMO_OWNER, post("/customer-payments/bank-import"), Map.of("projectId", project, "dryRun", false,
            "rows", rows), 200);
        assertEquals(0, again.path("recorded").asInt());
        assertEquals(3, again.path("already").asInt());
        assertEquals(3, call(DEMO_OWNER, get("/customer-payments").param("projectId", project), null, 200).size());

        // Nothing to read is refused whole.
        call(DEMO_OWNER, post("/customer-payments/bank-import"), Map.of("projectId", project, "dryRun", true, "rows", List.of()), 400);
    }

    private String customer(String project, String name) throws Exception {
        return call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", true), 200)
            .path("partnerId").asText();
    }

    private static Map<String, Object> row(String on, String amount, String depositor, String memo, String partnerId) {
        Map<String, Object> row = new HashMap<>();
        row.put("receivedOn", on);
        row.put("amount", amount);
        row.put("depositor", depositor);
        row.put("memo", memo);
        row.put("partnerId", partnerId);
        return row;
    }

    private static List<String> statuses(JsonNode response) {
        List<String> found = new ArrayList<>();
        response.path("rows").forEach(one -> found.add(one.path("status").asText()));
        return found;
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
