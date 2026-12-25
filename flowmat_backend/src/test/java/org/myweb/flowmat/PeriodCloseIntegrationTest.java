package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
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
 * Closing months (docs/architecture/adr/ADR-102-month-close.md), with made-up partners: each of the money documents is neither
 * recorded nor cancelled on a closed date, repeats still answer, and closing and a write at once never slip past each other.
 */
@AutoConfigureMockMvc
class PeriodCloseIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private ProjectCalendarQuery calendar;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private DataSource database;

    @Test
    void aClosedMonthsDocumentsAreNeitherRecordedNorCancelled() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = ok(post("/projects"), Map.of("projectName", "Close " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        LocalDate today = calendar.today(project);
        LocalDate last = today.withDayOfMonth(1).minusDays(3);
        LocalDate older = today.withDayOfMonth(1).minusMonths(1).minusDays(3);
        String lastMonth = YearMonth.from(last).toString();
        String olderMonth = YearMonth.from(older).toString();
        ok(put("/billing-profiles/" + project), Map.of("companyName", "Mill Works " + tag, "businessNumber", "123-45-67891"));
        String bakery = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true,
            "businessNumber", "220-81-62517")).path("partnerId").asText();
        String millName = "Mill Co " + tag;
        String mill = ok(post("/partners"), Map.of("projectId", project, "partnerName", millName, "customer", false,
            "supplier", true)).path("partnerId").asText();
        String bread = ok(post("/items"), Map.of("projectId", project, "itemCode", "CL-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N")).path("itemId").asText();
        String shelf = ok(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 40, "location", "FG"))
            .path("inventoryId").asText();

        // One of each kind, dated in the older month.
        Map<String, Object> invoiceBody = new HashMap<>();
        JsonNode invoice = bill(project, bakery, bread, shelf, older);
        String invoiceId = invoice.path("invoiceId").asText();
        JsonNode otherShipment = ship(project, bakery, bread, shelf, older);
        invoiceBody.putAll(Map.of("projectId", project, "partnerId", bakery, "shipmentIds",
            List.of(otherShipment.path("shipmentId").asText()), "issueDate", older.toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()));
        String allowanceLine = ok(get("/sales-invoices/" + invoiceId + "/allowance-lines"), null).get(0).path("invoiceLineId").asText();
        Map<String, Object> creditBody = Map.of("invoiceId", invoiceId, "issueDate", older.toString(), "reason", "Dented",
            "allowances", List.of(Map.of("invoiceLineId", allowanceLine, "supplyAmount", new BigDecimal("1000"))),
            "requestId", UUID.randomUUID().toString());
        String credit = ok(post("/sales-credit-notes"), creditBody).path("creditNoteId").asText();
        Map<String, Object> writeOffBody = Map.of("invoiceId", invoiceId, "amount", new BigDecimal("100"),
            "writtenOffOn", older.toString(), "reason", "Short", "requestId", UUID.randomUUID().toString());
        String writeOff = ok(post("/sales-write-offs"), writeOffBody).path("writeOffId").asText();
        Map<String, Object> receivedBody = new HashMap<>(Map.of("projectId", project, "partnerId", bakery, "receivedOn",
            older.toString(), "amount", new BigDecimal("9000"), "method", "cash", "requestId", UUID.randomUUID().toString()));
        String received = ok(post("/customer-payments"), receivedBody).path("paymentId").asText();
        Map<String, Object> refundBody = Map.of("paymentId", received, "amount", new BigDecimal("100"), "refundedOn", older.toString(),
            "method", "cash", "reason", "Overpaid", "requestId", UUID.randomUUID().toString());
        String refund = ok(post("/customer-refunds"), refundBody).path("refundId").asText();
        JsonNode draft = ok(post("/purchase-orders"), Map.of("projectId", project, "supplierName", millName,
            "lines", List.of(Map.of("itemId", bread, "quantity", 10, "unitPrice", 100))));
        String orderPath = "/purchase-orders/" + draft.path("purchaseOrderId").asText();
        String line = ok(post(orderPath + "/order"), null).path("lines").get(0).path("lineId").asText();
        for (int at = 0; at < 2; at++) {
            ok(post(orderPath + "/receipts"), Map.of("requestId", UUID.randomUUID().toString(),
                "lines", List.of(Map.of("lineId", line, "quantity", 5, "location", "RM"))));
        }
        JsonNode candidates = ok(get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", mill), null);
        Map<String, Object> boughtBody = new HashMap<>(Map.of("projectId", project, "partnerId", mill, "receiptIds",
            List.of(candidates.get(0).path("receiptId").asText()), "issueDate", older.toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()));
        String bought = ok(post("/purchase-invoices"), boughtBody).path("invoiceId").asText();
        Map<String, Object> paidBody = new HashMap<>(Map.of("projectId", project, "partnerId", mill, "paidOn", older.toString(),
            "amount", new BigDecimal("300"), "method", "cash", "requestId", UUID.randomUUID().toString()));
        String paid = ok(post("/supplier-payments"), paidBody).path("paymentId").asText();
        // Cancelled before the close, to be asked again after it.
        String dropped = ok(post("/customer-payments"), Map.of("projectId", project, "partnerId", bakery, "receivedOn",
            older.toString(), "amount", new BigDecimal("10"), "method", "cash", "requestId", UUID.randomUUID().toString()))
            .path("paymentId").asText();
        ok(post("/customer-payments/" + dropped + "/cancel"), Map.of("reason", "Twice"));

        // Only the owner closes, only a month that has ended, and what it holds is shown first.
        String viewer = viewer(project);
        Map<String, Object> close = Map.of("projectId", project, "throughMonth", olderMonth, "requestId", UUID.randomUUID().toString());
        assertEquals(403, status(post("/period-closes"), close, viewer));
        assertEquals(400, status(post("/period-closes"), Map.of("projectId", project, "throughMonth",
            YearMonth.from(today).toString(), "requestId", UUID.randomUUID().toString()), DEMO_OWNER));
        JsonNode preview = ok(get("/period-closes/preview").param("projectId", project).param("throughMonth", olderMonth), null);
        assertEquals(1, preview.path("salesInvoices").path("count").asInt());
        assertEquals(1, preview.path("purchaseInvoices").path("count").asInt());
        assertEquals(1, preview.path("customerPayments").path("count").asInt());
        assertEquals(1, preview.path("supplierPayments").path("count").asInt());
        // Text the database cannot keep is refused as bad input, not as a conflict.
        assertEquals(400, status(post("/period-closes"), Map.of("projectId", project, "throughMonth", olderMonth, "reason", "a\u0000b",
            "requestId", UUID.randomUUID().toString()), DEMO_OWNER));
        assertEquals(400, status(post("/period-closes"), Map.of("projectId", project, "throughMonth", olderMonth,
            "requestId", "a\u0000b"), DEMO_OWNER));
        ok(post("/period-closes"), close);
        ok(post("/period-closes"), close);
        JsonNode state = ok(get("/period-closes").param("projectId", project), null);
        assertEquals(olderMonth, state.path("closedThrough").asText());
        assertEquals(1, state.path("history").size());
        assertTrue(state.path("canManage").asBoolean());

        // Nothing new on a closed date, and nothing there cancelled.
        receivedBody.put("requestId", UUID.randomUUID().toString());
        boughtBody.put("requestId", UUID.randomUUID().toString());
        boughtBody.put("receiptIds", List.of(candidates.get(1).path("receiptId").asText()));
        paidBody.put("requestId", UUID.randomUUID().toString());
        refused(post("/sales-invoices"), invoiceBody);
        refused(post("/sales-credit-notes"), fresh(creditBody));
        refused(post("/sales-write-offs"), fresh(writeOffBody));
        refused(post("/customer-payments"), receivedBody);
        refused(post("/customer-refunds"), fresh(refundBody));
        refused(post("/purchase-invoices"), boughtBody);
        refused(post("/supplier-payments"), paidBody);
        Map<String, Object> why = Map.of("reason", "Wrong");
        refused(post("/sales-invoices/" + invoiceId + "/cancel"), why);
        refused(post("/sales-credit-notes/" + credit + "/cancel"), why);
        refused(post("/sales-write-offs/" + writeOff + "/cancel"), why);
        refused(post("/customer-payments/" + received + "/cancel"), why);
        refused(post("/customer-refunds/" + refund + "/cancel"), why);
        refused(post("/purchase-invoices/" + bought + "/cancel"), why);
        refused(post("/supplier-payments/" + paid + "/cancel"), why);

        // A repeat of what was done before the close answers as before, and putting money on invoices stays open.
        ok(post("/sales-credit-notes"), creditBody);
        ok(post("/sales-write-offs"), writeOffBody);
        ok(post("/customer-refunds"), refundBody);
        ok(post("/customer-payments/" + dropped + "/cancel"), why);
        ok(post("/supplier-payments/" + paid + "/releases"), Map.of("invoiceId", bought, "requestId", UUID.randomUUID().toString()));

        // The next month is open; a bank file records its open days and says which are closed.
        ok(post("/period-closes"), Map.of("projectId", project, "throughMonth", lastMonth, "requestId", UUID.randomUUID().toString()));
        Map<String, Object> file = Map.of("projectId", project, "dryRun", false, "rows", List.of(
            Map.of("receivedOn", last.toString(), "amount", "50", "depositor", "Bakery " + tag, "partnerId", bakery),
            Map.of("receivedOn", today.toString(), "amount", "60", "depositor", "Bakery " + tag, "partnerId", bakery)));
        JsonNode imported = ok(post("/customer-payments/bank-import"), file);
        assertEquals("error", imported.path("rows").get(0).path("status").asText(), imported.toString());
        assertEquals("Closed through " + lastMonth + "; only the project owner can reopen it.",
            imported.path("rows").get(0).path("message").asText());
        assertEquals("recorded", imported.path("rows").get(1).path("status").asText(), imported.toString());
        JsonNode out = ok(post("/supplier-payments/bank-import"), Map.of("projectId", project, "dryRun", true, "rows",
            List.of(Map.of("paidOn", last.toString(), "amount", "50", "payee", millName))));
        assertEquals("error", out.path("rows").get(0).path("status").asText(), out.toString());

        // Reopening to the older month opens only what is after it; reopening everything needs a reason and opens both.
        assertEquals(400, status(post("/period-closes/reopen"), Map.of("projectId", project, "throughMonth", olderMonth,
            "requestId", UUID.randomUUID().toString()), DEMO_OWNER));
        ok(post("/period-closes/reopen"), Map.of("projectId", project, "throughMonth", olderMonth, "reason", "Late bill",
            "requestId", UUID.randomUUID().toString()));
        refused(post("/customer-refunds/" + refund + "/cancel"), why);
        JsonNode open = ok(post("/period-closes/reopen"), Map.of("projectId", project, "reason", "Audit",
            "requestId", UUID.randomUUID().toString()));
        assertTrue(open.path("closedThrough").isNull());
        assertEquals(4, open.path("history").size());
        ok(post("/customer-refunds/" + refund + "/cancel"), why);
    }

    /** A payment already waiting for the billing lock when the month closes is checked against the close, not before it. */
    @Test
    void aWriteWaitingOnTheLockSeesTheClose() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = ok(post("/projects"), Map.of("projectName", "Race " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        LocalDate last = calendar.today(project).withDayOfMonth(1).minusDays(3);
        String bakery = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true))
            .path("partnerId").asText();
        Map<String, Object> body = Map.of("projectId", project, "partnerId", bakery, "receivedOn", last.toString(),
            "amount", new BigDecimal("10"), "method", "cash", "requestId", UUID.randomUUID().toString());

        CompletableFuture<Integer> payment;
        try (Connection closing = database.getConnection()) {
            closing.setAutoCommit(false);
            try (PreparedStatement lock = closing.prepareStatement("select pg_advisory_xact_lock(hashtext(?))")) {
                lock.setString(1, "sales-invoice|" + project);
                lock.execute();
            }
            payment = CompletableFuture.supplyAsync(() -> {
                try {
                    return status(post("/customer-payments"), body, DEMO_OWNER);
                } catch (Exception exception) {
                    throw new IllegalStateException(exception);
                }
            });
            long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
            while (jdbc.queryForObject("select count(*) from pg_locks where locktype = 'advisory' and not granted", Integer.class) == 0) {
                assertTrue(System.nanoTime() < until, "the payment never waited for the lock");
                Thread.sleep(20);
            }
            try (PreparedStatement add = closing.prepareStatement("insert into billing_period_close(close_id, project_id, seq, "
                + "action, closed_through, request_id, acted_by, acted_at) values (?, ?, 1, 'close', ?, ?, ?, now())")) {
                add.setString(1, UUID.randomUUID().toString());
                add.setString(2, project);
                add.setObject(3, last.withDayOfMonth(1));
                add.setString(4, "race-" + tag);
                add.setString(5, DEMO_OWNER);
                add.executeUpdate();
            }
            closing.commit();
        }
        assertEquals(409, payment.get(20, TimeUnit.SECONDS));
    }

    private void refused(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))
            .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        String message = mapper.readTree(response.getContentAsString()).path("message").asText();
        assertEquals(409, response.getStatus(), message);
        assertTrue(message.startsWith("Closed through "), message);
    }

    private static Map<String, Object> fresh(Map<String, Object> body) {
        Map<String, Object> copy = new HashMap<>(body);
        copy.put("requestId", UUID.randomUUID().toString());
        return copy;
    }

    private String viewer(String project) {
        String id = ProjectSweepIds.user(jdbc, UUID.randomUUID().toString());
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), project, id, "viewer");
        return id;
    }

    private JsonNode ship(String project, String customer, String item, String inventory, LocalDate on) throws Exception {
        JsonNode order = ok(post("/sales-orders"), Map.of("projectId", project, "partnerId", customer, "orderDate", on.toString(),
            "lines", List.of(Map.of("itemId", item, "quantity", 8, "unitPrice", 1000))));
        String orderId = order.path("salesOrderId").asText();
        ok(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0));
        return ok(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", on.toString(),
            "requestId", "cl-" + UUID.randomUUID(), "lines", List.of(Map.of(
                "orderLineId", order.path("lines").get(0).path("lineId").asText(), "inventoryId", inventory, "quantity", 8))));
    }

    private JsonNode bill(String project, String customer, String item, String inventory, LocalDate on) throws Exception {
        JsonNode shipment = ship(project, customer, item, inventory, on);
        return ok(post("/sales-invoices"), Map.of("projectId", project, "partnerId", customer,
            "shipmentIds", List.of(shipment.path("shipmentId").asText()), "issueDate", on.toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()));
    }

    private int status(MockHttpServletRequestBuilder request, Object body, String user) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user))
            .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        return mvc.perform(request).andReturn().getResponse().getStatus();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(200, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
