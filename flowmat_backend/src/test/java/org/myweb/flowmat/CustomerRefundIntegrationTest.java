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
 * 고객 환불(docs/architecture/adr/ADR-076-customer-refunds.md), 프로젝트 하나 안에서: 입금 가운데 전표에 없는 돈까지만 돌려주고,
 * 돌려준 만큼 남은 입금과 미수의 남은 입금이 줄고, 환불이 있는 입금은 취소되지 않고, 분개는 외상매출금/보통예금이며, 같은 request id는 한 번만 한다.
 */
@AutoConfigureMockMvc
class CustomerRefundIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void moneyOnNoInvoiceGoesBackOnceAndIntoTheJournal() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Refund " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        Map<String, Object> profile = new HashMap<>(Map.of("companyName", "Mill " + tag, "businessNumber", "123-45-67891",
            "representative", "Lee"));
        profile.put("expectedVersion", null);
        call(DEMO_OWNER, put("/billing-profiles/" + project), profile, 200);
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "RF-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        String shelf = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 50,
            "location", "A1"), 200).path("inventoryId").asText();
        String bakery = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();

        // 11,000 전표에 15,000을 받았다: 4,000이 어느 전표에도 없다.
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery,
            "orderDate", today.toString(), "lines", List.of(Map.of("itemId", bread, "quantity", 10, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        String shipment = call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId",
                order.path("lines").get(0).path("lineId").asText(), "inventoryId", shelf, "quantity", 10))), 200).path("shipmentId").asText();
        call(DEMO_OWNER, post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery,
            "shipmentIds", List.of(shipment), "issueDate", today.toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()), 200);
        String payment = call(DEMO_OWNER, post("/customer-payments"), Map.of("projectId", project, "partnerId", bakery,
            "receivedOn", today.toString(), "amount", new BigDecimal("15000"), "method", "bank_transfer",
            "requestId", UUID.randomUUID().toString()), 200).path("paymentId").asText();
        assertDecimal("4000", paymentRow(project, payment).path("unapplied"));

        // 거절: 이유 없음, 남은 것보다 큼, 입금일 전, 모르는 방법, 보는 사람.
        call(DEMO_OWNER, post("/customer-refunds"), refund(payment, today, "1000", "bank_transfer", " ", "r0"), 400);
        call(DEMO_OWNER, post("/customer-refunds"), refund(payment, today, "4001", "bank_transfer", "Overpaid", "r0"), 409);
        call(DEMO_OWNER, post("/customer-refunds"), refund(payment, today.minusDays(1), "1000", "bank_transfer", "Overpaid", "r0"), 400);
        call(DEMO_OWNER, post("/customer-refunds"), refund(payment, today, "1000", "cheque", "Overpaid", "r0"), 400);
        call(member(project), post("/customer-refunds"), refund(payment, today, "1000", "bank_transfer", "Overpaid", "r0"), 403);

        // 1,000을 돌려준다; 다시 보내도 한 번이다.
        String requestId = UUID.randomUUID().toString();
        JsonNode first = call(DEMO_OWNER, post("/customer-refunds"), refund(payment, today, "1000", "bank_transfer", "Overpaid", requestId), 200);
        assertEquals("RF-0001", first.path("refundNumber").asText());
        call(DEMO_OWNER, post("/customer-refunds"), refund(payment, today, "1000", "bank_transfer", "Overpaid", requestId), 200);
        assertEquals(1, call(DEMO_OWNER, get("/customer-refunds").param("projectId", project), null, 200).size());
        JsonNode row = paymentRow(project, payment);
        assertDecimal("3000", row.path("unapplied"));
        assertDecimal("1000", row.path("refunded"));
        assertDecimal("3000", unapplied(project, bakery));

        // 금액을 비우면 남은 3,000 전부, 현금으로; 그 뒤에는 돌려줄 게 없다.
        JsonNode rest = call(DEMO_OWNER, post("/customer-refunds"), refund(payment, today, null, "cash", "Closing", UUID.randomUUID().toString()), 200);
        assertDecimal("3000", rest.path("amount"));
        call(DEMO_OWNER, post("/customer-refunds"), refund(payment, today, "1", "cash", "Again", UUID.randomUUID().toString()), 409);
        assertDecimal("0", unapplied(project, bakery));

        // 환불이 있는 입금은 취소되지 않는다; 환불을 취소하면 그 돈은 다시 입금에 남는다.
        call(DEMO_OWNER, post("/customer-payments/" + payment + "/cancel"), Map.of("reason", "Wrong"), 409);
        String restId = rest.path("refundId").asText();
        call(DEMO_OWNER, post("/customer-refunds/" + restId + "/cancel"), Map.of("reason", " "), 400);
        assertEquals("cancelled", call(DEMO_OWNER, post("/customer-refunds/" + restId + "/cancel"), Map.of("reason", "Kept as credit"), 200)
            .path("status").asText());
        assertDecimal("3000", paymentRow(project, payment).path("unapplied"));
        assertDecimal("3000", unapplied(project, bakery));

        // 분개: 외상매출금 차변, 보통예금 대변; 취소한 현금 환불은 나오지 않는다.
        var response = mvc.perform(get("/accounting-export").param("projectId", project).param("from", today.toString())
            .param("to", today.toString()).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        String csv = response.getContentAsString(StandardCharsets.UTF_8);
        assertTrue(csv.contains("RF-0001,refund,1,108,외상매출금,1000,0"), csv);
        assertTrue(csv.contains("RF-0001,refund,2,103,보통예금,0,1000"), csv);
        assertTrue(!csv.contains("RF-0002"), csv);
    }

    private JsonNode paymentRow(String project, String payment) throws Exception {
        for (JsonNode one : call(DEMO_OWNER, get("/customer-payments").param("projectId", project), null, 200)) {
            if (one.path("paymentId").asText().equals(payment)) return one;
        }
        throw new AssertionError("no payment " + payment);
    }

    private JsonNode unapplied(String project, String partner) throws Exception {
        for (JsonNode one : call(DEMO_OWNER, get("/receivables").param("projectId", project), null, 200)) {
            if (one.path("partnerId").asText().equals(partner)) return one.path("unapplied");
        }
        return mapper.getNodeFactory().numberNode(BigDecimal.ZERO);
    }

    private static Map<String, Object> refund(String payment, LocalDate on, String amount, String method, String reason, String requestId) {
        Map<String, Object> body = new HashMap<>();
        body.put("paymentId", payment);
        body.put("refundedOn", on.toString());
        body.put("amount", amount == null ? null : new BigDecimal(amount));
        body.put("method", method);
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
