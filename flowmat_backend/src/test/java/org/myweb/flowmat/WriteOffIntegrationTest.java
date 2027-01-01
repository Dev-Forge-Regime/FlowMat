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
 * 대손 처리(docs/architecture/adr/ADR-075-bad-debt.md), 프로젝트 하나 안에서: 남은 받을 돈까지만 떼어 내고, 미수에서 빠지고,
 * 그 전표는 대손을 취소하기 전에는 취소되지 않고, 분개는 대손상각비/외상매출금이며, 같은 request id는 한 번만 한다.
 */
@AutoConfigureMockMvc
class WriteOffIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void whatWillNotBeReceivedComesOffTheInvoiceAndIntoTheJournal() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Write-off " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        Map<String, Object> profile = new HashMap<>(Map.of("companyName", "Mill " + tag, "businessNumber", "123-45-67891",
            "representative", "Lee"));
        profile.put("expectedVersion", null);
        call(DEMO_OWNER, put("/billing-profiles/" + project), profile, 200);
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "WO-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        String shelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 50,
            "location", "A1"), 200).path("inventoryId").asText();
        String bakery = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();

        // 11,000 전표에 1,000을 받았다: 10,000이 남는다.
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery,
            "orderDate", today.toString(), "lines", List.of(Map.of("itemId", bread, "quantity", 10, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        String shipment = call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId",
                order.path("lines").get(0).path("lineId").asText(), "inventoryId", shelf, "quantity", 10))), 200).path("shipmentId").asText();
        String invoice = call(DEMO_OWNER, post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery,
            "shipmentIds", List.of(shipment), "issueDate", today.toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()), 200).path("invoiceId").asText();
        call(DEMO_OWNER, post("/customer-payments"), Map.of("projectId", project, "partnerId", bakery, "receivedOn", today.toString(),
            "amount", new BigDecimal("1000"), "method", "bank_transfer", "requestId", UUID.randomUUID().toString()), 200);

        // 거절: 이유 없음, 남은 것보다 큼, 발행일 전, 보는 사람.
        call(DEMO_OWNER, post("/sales-write-offs"), writeOff(invoice, today, "4000", " ", "w0"), 400);
        call(DEMO_OWNER, post("/sales-write-offs"), writeOff(invoice, today, "10001", "Closed down", "w0"), 409);
        call(DEMO_OWNER, post("/sales-write-offs"), writeOff(invoice, today.minusDays(1), "4000", "Closed down", "w0"), 400);
        call(member(project), post("/sales-write-offs"), writeOff(invoice, today, "4000", "Closed down", "w0"), 403);

        // 4,000을 떼어 낸다; 다시 보내도 한 번이다.
        String requestId = UUID.randomUUID().toString();
        JsonNode first = call(DEMO_OWNER, post("/sales-write-offs"), writeOff(invoice, today, "4000", "Closed down", requestId), 200);
        assertEquals("WO-0001", first.path("writeOffNumber").asText());
        call(DEMO_OWNER, post("/sales-write-offs"), writeOff(invoice, today, "4000", "Closed down", requestId), 200);
        assertEquals(1, call(DEMO_OWNER, get("/sales-write-offs").param("projectId", project), null, 200).size());
        assertEquals(1, call(DEMO_OWNER, get("/sales-write-offs").param("projectId", project).param("invoiceId", invoice), null, 200).size());
        assertEquals(0, call(DEMO_OWNER, get("/sales-write-offs").param("projectId", project).param("invoiceId", "another"), null, 200).size());
        assertDecimal("6000", balance(project, bakery));

        // 금액을 비우면 남은 6,000 전부; 그 뒤에는 남은 게 없다.
        JsonNode rest = call(DEMO_OWNER, post("/sales-write-offs"), writeOff(invoice, today, null, "Bankrupt", UUID.randomUUID().toString()), 200);
        assertDecimal("6000", rest.path("amount"));
        call(DEMO_OWNER, post("/sales-write-offs"), writeOff(invoice, today, "1", "Again", UUID.randomUUID().toString()), 409);
        assertDecimal("0", balance(project, bakery));

        // 대손이 있는 전표는 취소되지 않는다; 대손을 취소하면 다시 받을 돈이다.
        call(DEMO_OWNER, post("/sales-invoices/" + invoice + "/cancel"), Map.of("reason", "Wrong"), 409);
        String restId = rest.path("writeOffId").asText();
        call(DEMO_OWNER, post("/sales-write-offs/" + restId + "/cancel"), Map.of("reason", " "), 400);
        assertEquals("cancelled", call(DEMO_OWNER, post("/sales-write-offs/" + restId + "/cancel"), Map.of("reason", "Paid after all"), 200)
            .path("status").asText());
        assertDecimal("6000", balance(project, bakery));

        // 분개: 대손상각비(기본 835) 차변, 외상매출금 대변.
        var response = mvc.perform(get("/accounting-export").param("projectId", project).param("from", today.toString())
            .param("to", today.toString()).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        String csv = response.getContentAsString(StandardCharsets.UTF_8);
        assertTrue(csv.contains("WO-0001,bad_debt,1,835,대손상각비,4000,0"), csv);
        assertTrue(csv.contains("WO-0001,bad_debt,2,108,외상매출금,0,4000"), csv);
        assertTrue(!csv.contains("WO-0002"), csv);
        assertEquals("835", call(DEMO_OWNER, get("/accounting-profiles/" + project), null, 200).path("badDebtAccount").asText());
    }

    private JsonNode balance(String project, String partner) throws Exception {
        for (JsonNode one : call(DEMO_OWNER, get("/receivables").param("projectId", project), null, 200)) {
            if (one.path("partnerId").asText().equals(partner)) return one.path("balance");
        }
        return mapper.getNodeFactory().numberNode(BigDecimal.ZERO);
    }

    private static Map<String, Object> writeOff(String invoice, LocalDate on, String amount, String reason, String requestId) {
        Map<String, Object> body = new HashMap<>();
        body.put("invoiceId", invoice);
        body.put("writtenOffOn", on.toString());
        body.put("amount", amount == null ? null : new BigDecimal(amount));
        body.put("reason", reason);
        body.put("requestId", requestId);
        return body;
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
