package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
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
 * The journal export (docs/architecture/adr/ADR-061-accounting-export.md), in a project of its own: sales and purchase invoices,
 * customer and supplier payments as balanced lines on the project's account codes; a document cancelled in the period it was made
 * is left out, one made before the period is reversed on its cancel day.
 */
@AutoConfigureMockMvc
class AccountingExportIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void documentsBecomeBalancedJournalLines() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Journal " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        call(DEMO_OWNER, put("/billing-profiles/" + project), new HashMap<>(Map.of("companyName", "Mill Works " + tag,
            "businessNumber", "123-45-67891")), 200);
        String bakery = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true,
            "businessNumber", "220-81-62517"), 200).path("partnerId").asText();
        String mill = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Mill Co " + tag, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        String bread = item(project, "AC-BREAD-" + tag, "finished_good");
        String flour = item(project, "AC-FLOUR-" + tag, "raw_material");
        String stock = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 10, "location", "FG"),
            200).path("inventoryId").asText();

        // Sales: a taxable invoice of 1,000 + 100 and a zero-rated one of 1,000.
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", 2, "unitPrice", 1000))), 200);
        call(DEMO_OWNER, post("/sales-orders/" + order.path("salesOrderId").asText() + "/confirm"), Map.of("expectedVersion", 0), 200);
        String lineId = order.path("lines").get(0).path("lineId").asText();
        String first = ship(order.path("salesOrderId").asText(), today, lineId, stock);
        String second = ship(order.path("salesOrderId").asText(), today, lineId, stock);
        salesInvoice(project, bakery, first, today, "taxable");
        salesInvoice(project, bakery, second, today, "zero_rated");
        // Money in: 1,100 by transfer; 500 in cash, cancelled the same day; 300 received ten days ago and cancelled today.
        receive(project, bakery, "1100", "bank_transfer", today);
        String cash = receive(project, bakery, "500", "cash", today);
        call(DEMO_OWNER, post("/customer-payments/" + cash + "/cancel"), Map.of("reason", "Counted twice"), 200);
        String early = receive(project, bakery, "300", "bank_transfer", today.minusDays(10));
        call(DEMO_OWNER, post("/customer-payments/" + early + "/cancel"), Map.of("reason", "Bounced"), 200);

        // Purchases: 2 of flour at 1,000 received and invoiced; 200 settled by an offset, 2,000 paid.
        JsonNode draft = call(DEMO_OWNER, post("/purchase-orders"), Map.of("projectId", project, "supplierName", "Mill Co " + tag,
            "lines", List.of(Map.of("itemId", flour, "quantity", 2, "unitPrice", 1000))), 200);
        JsonNode po = call(DEMO_OWNER, post("/purchase-orders/" + draft.path("purchaseOrderId").asText() + "/order"), null, 200);
        call(DEMO_OWNER, post("/purchase-orders/" + po.path("purchaseOrderId").asText() + "/receipts"), Map.of("requestId",
            UUID.randomUUID().toString(), "lines", List.of(Map.of("lineId", po.path("lines").get(0).path("lineId").asText(), "quantity", 2,
                "location", "RM"))), 200);
        String receipt = call(DEMO_OWNER, get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", mill), null, 200)
            .get(0).path("receiptId").asText();
        Map<String, Object> bill = new HashMap<>(Map.of("projectId", project, "partnerId", mill, "receiptIds", List.of(receipt),
            "issueDate", today.toString(), "taxType", "taxable", "requestId", UUID.randomUUID().toString()));
        bill.put("supplierInvoiceNumber", "T-" + tag);
        call(DEMO_OWNER, post("/purchase-invoices"), bill, 200);
        pay(project, mill, "200", "offset", today);
        pay(project, mill, "2000", "bank_transfer", today);

        List<Map<String, String>> lines = export(project, today, today);
        assertBalanced(lines);
        assertEquals(List.of("108:1100:0", "401:0:1000", "255:0:100"), entries(lines, "INV-0001", false));
        assertEquals(List.of("108:1000:0", "401:0:1000"), entries(lines, "INV-0002", false));
        assertEquals(List.of("103:1100:0", "108:0:1100"), entries(lines, "RCV-0001", false));
        assertTrue(entries(lines, "RCV-0002", false).isEmpty(), "issued and cancelled in the period: left out");
        assertEquals(List.of("108:300:0", "103:0:300"), entries(lines, "RCV-0003", true), "made before the period: reversed today");
        assertEquals(List.of("153:2000:0", "135:200:0", "251:0:2200"), entries(lines, "PIN-0001", false));
        assertEquals(List.of("251:200:0", "153:0:200"), entries(lines, "PAY-0001", false));
        assertEquals(List.of("251:2000:0", "103:0:2000"), entries(lines, "PAY-0002", false));
        assertEquals("220-81-62517", lines.stream().filter(one -> one.get("voucher_number").equals("INV-0001")).findFirst().orElseThrow()
            .get("partner_business_number"));
        // Over the eleven days the early payment and its cancel are both inside, so neither is there; before today the payment shows.
        assertTrue(entries(export(project, today.minusDays(10), today), "RCV-0003", false).isEmpty());
        assertEquals(List.of("103:300:0", "108:0:300"), entries(export(project, today.minusDays(10), today.minusDays(1)), "RCV-0003", false));

        // The company's own codes: only an editor saves them, from the version loaded.
        JsonNode codes = call(DEMO_OWNER, get("/accounting-profiles/" + project), null, 200);
        assertEquals("401", codes.path("revenueAccount").asText());
        assertEquals(0, codes.path("version").asLong());
        Map<String, Object> mine = new HashMap<>(mapper.convertValue(codes, Map.class));
        mine.put("revenueAccount", "4010");
        mine.put("expectedVersion", 0);
        String viewer = member(project);
        call(viewer, put("/accounting-profiles/" + project), mine, 403);
        mine.put("expectedVersion", 5);
        call(DEMO_OWNER, put("/accounting-profiles/" + project), mine, 409);
        mine.put("expectedVersion", 0);
        mine.put("bankAccount", "bad code!");
        call(DEMO_OWNER, put("/accounting-profiles/" + project), mine, 400);
        mine.put("bankAccount", "103");
        assertEquals(1, call(DEMO_OWNER, put("/accounting-profiles/" + project), mine, 200).path("version").asLong());
        assertEquals(List.of("108:1100:0", "4010:0:1000", "255:0:100"), entries(export(project, today, today), "INV-0001", false));
        assertFalse(export(project, today.plusDays(1), today.plusDays(2)).stream().anyMatch(one -> one.get("voucher_number").startsWith("INV")));
    }

    /** Saved at the same moment from one version, one is kept and the others are told: the first save, with no row yet, and a later one. */
    @Test
    void ofSavesFromOneVersionOnlyOneIsKept() throws Exception {
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Codes " + UUID.randomUUID(), "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        for (int version = 0; version < 2; version++) {
            JsonNode codes = call(DEMO_OWNER, get("/accounting-profiles/" + project), null, 200);
            assertEquals(version, codes.path("version").asLong());
            int saves = 6;
            CyclicBarrier together = new CyclicBarrier(saves);
            List<Integer> answers = new ArrayList<>();
            List<Future<Integer>> sent = new ArrayList<>();
            try (ExecutorService pool = Executors.newFixedThreadPool(saves)) {
                for (int one = 0; one < saves; one++) {
                    Map<String, Object> mine = new HashMap<>(mapper.convertValue(codes, Map.class));
                    mine.put("revenueAccount", "40" + version + one);
                    mine.put("expectedVersion", version);
                    byte[] body = mapper.writeValueAsBytes(mine);
                    sent.add(pool.submit(() -> {
                        together.await(20, TimeUnit.SECONDS);
                        return mvc.perform(put("/accounting-profiles/" + project).contentType(MediaType.APPLICATION_JSON).content(body)
                            .header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse().getStatus();
                    }));
                }
                for (Future<Integer> one : sent) {
                    answers.add(one.get(60, TimeUnit.SECONDS));
                }
            }
            assertEquals(1, answers.stream().filter(one -> one == 200).count(), answers.toString());
            assertEquals(saves - 1, answers.stream().filter(one -> one == 409).count(), answers.toString());
        }
    }

    private static void assertBalanced(List<Map<String, String>> lines) {
        Map<String, BigDecimal[]> sums = new LinkedHashMap<>();
        for (Map<String, String> one : lines) {
            BigDecimal[] sum = sums.computeIfAbsent(one.get("date") + one.get("voucher_number") + one.get("memo"), key -> new BigDecimal[] {
                BigDecimal.ZERO, BigDecimal.ZERO});
            sum[0] = sum[0].add(new BigDecimal(one.get("debit")));
            sum[1] = sum[1].add(new BigDecimal(one.get("credit")));
        }
        sums.forEach((voucher, sum) -> assertEquals(0, sum[0].compareTo(sum[1]), voucher));
    }

    private static List<String> entries(List<Map<String, String>> lines, String voucher, boolean reversal) {
        return lines.stream().filter(one -> one.get("voucher_number").equals(voucher) && one.get("memo").startsWith("취소") == reversal)
            .map(one -> one.get("account_code") + ":" + one.get("debit") + ":" + one.get("credit")).toList();
    }

    private List<Map<String, String>> export(String project, LocalDate from, LocalDate to) throws Exception {
        var response = mvc.perform(get("/accounting-export").param("projectId", project).param("from", from.toString())
            .param("to", to.toString()).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertEquals(200, response.getStatus());
        String[] rows = response.getContentAsString(StandardCharsets.UTF_8).replace("﻿", "").split("\n");
        String[] header = rows[0].split(",");
        List<Map<String, String>> lines = new ArrayList<>();
        for (int i = 1; i < rows.length; i++) {
            String[] cells = rows[i].split(",", -1);
            Map<String, String> row = new HashMap<>();
            for (int c = 0; c < header.length; c++) row.put(header[c], c < cells.length ? cells[c] : "");
            lines.add(row);
        }
        return lines;
    }

    private void salesInvoice(String project, String partner, String shipment, LocalDate on, String taxType) throws Exception {
        call(DEMO_OWNER, post("/sales-invoices"), Map.of("projectId", project, "partnerId", partner, "shipmentIds", List.of(shipment),
            "issueDate", on.toString(), "taxType", taxType, "requestId", UUID.randomUUID().toString()), 200);
    }

    private String receive(String project, String partner, String amount, String method, LocalDate on) throws Exception {
        return call(DEMO_OWNER, post("/customer-payments"), Map.of("projectId", project, "partnerId", partner, "receivedOn", on.toString(),
            "amount", new BigDecimal(amount), "method", method, "allocations", List.of(), "requestId", UUID.randomUUID().toString()), 200)
            .path("paymentId").asText();
    }

    private void pay(String project, String partner, String amount, String method, LocalDate on) throws Exception {
        call(DEMO_OWNER, post("/supplier-payments"), Map.of("projectId", project, "partnerId", partner, "paidOn", on.toString(),
            "amount", new BigDecimal(amount), "method", method, "allocations", List.of(), "requestId", UUID.randomUUID().toString()), 200);
    }

    private String ship(String orderId, LocalDate on, String lineId, String stock) throws Exception {
        return call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", on.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId", lineId, "inventoryId", stock, "quantity", 1))),
            200).path("shipmentId").asText();
    }

    private String item(String project, String code, String type) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", type, "unitId", "unit_kg"), 200).path("itemId").asText();
    }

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
        String content = response.getContentAsString();
        JsonNode parsed = content.isBlank() ? mapper.createObjectNode() : mapper.readTree(content);
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
