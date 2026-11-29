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
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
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
 * Customer payments on sales invoices (docs/architecture/adr/ADR-057-customer-payments.md), in a project of its own: the invoices
 * that fall due first are filled first, money on no invoice is applied later, balances age, a payment is cancelled and never
 * changed, and what customers owe always equals issued totals less live allocations.
 */
@AutoConfigureMockMvc
class CustomerPaymentIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    @Test
    void paymentsFillInvoicesByDueDateAndWhatIsOwedAddsUp() throws Exception {
        Setup setup = setup(3);
        String project = setup.project;
        LocalDate today = setup.today;
        String bakery = setup.customer;
        String cafe = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Cafe " + setup.tag, "customer", true), 200)
            .path("partnerId").asText();
        // A: 1 x 1,000 + 10% = 1,100, due in 30 days. B: 2,200, issued ten days later, due in 40.
        JsonNode a = invoice(project, bakery, setup.shipments.get(0), today);
        JsonNode b = invoice(project, bakery, setup.shipments.get(1), today.plusDays(10));
        String invoiceA = a.path("invoiceId").asText();
        String invoiceB = b.path("invoiceId").asText();
        assertEquals(0, new BigDecimal("1100").compareTo(a.path("balance").decimalValue()));
        assertEquals(today.plusDays(40).toString(), b.path("dueDate").asText());

        // Refused: part of a won, nothing, a method that is none, another customer's invoice, more than an invoice's balance,
        // more than the payment, and a viewer.
        call(DEMO_OWNER, post("/customer-payments"), payment(project, bakery, "10.5", null), 400);
        call(DEMO_OWNER, post("/customer-payments"), payment(project, bakery, "0", null), 400);
        Map<String, Object> cheque = payment(project, bakery, "100", null);
        cheque.put("method", "cheque");
        call(DEMO_OWNER, post("/customer-payments"), cheque, 400);
        call(DEMO_OWNER, post("/customer-payments"), payment(project, cafe, "1100", List.of(share(invoiceA, "1100"))), 400);
        call(DEMO_OWNER, post("/customer-payments"), payment(project, bakery, "5000", List.of(share(invoiceA, "1200"))), 409);
        call(DEMO_OWNER, post("/customer-payments"), payment(project, bakery, "1000", List.of(share(invoiceA, "1100"))), 400);
        call(DEMO_OWNER, post("/customer-payments"), payment(project, bakery, "100", List.of(share(invoiceA, "50"), share(invoiceA, "50"))), 400);
        String viewer = member(project);
        call(viewer, post("/customer-payments"), payment(project, bakery, "100", null), 403);
        assertEquals(0, count("select count(*) from customer_payment where project_id = ?", project));

        // 2,000 fills A (due first) and puts 900 on B; a repeat records nothing more.
        Map<String, Object> first = payment(project, bakery, "2000", null);
        JsonNode p1 = call(DEMO_OWNER, post("/customer-payments"), first, 200);
        assertEquals("RCV-0001", p1.path("paymentNumber").asText());
        assertEquals(0, new BigDecimal("2000").compareTo(p1.path("allocated").decimalValue()));
        assertEquals(0, BigDecimal.ZERO.compareTo(p1.path("unapplied").decimalValue()));
        assertEquals("INV-0001", p1.path("allocations").get(0).path("invoiceNumber").asText());
        assertEquals(0, new BigDecimal("1100").compareTo(p1.path("allocations").get(0).path("amount").decimalValue()));
        assertEquals(0, new BigDecimal("900").compareTo(p1.path("allocations").get(1).path("amount").decimalValue()));
        assertEquals(p1.path("paymentId").asText(), call(DEMO_OWNER, post("/customer-payments"), first, 200).path("paymentId").asText());
        assertEquals(1, count("select count(*) from customer_payment where project_id = ?", project));
        assertEquals(2, count("select count(*) from payment_allocation where project_id = ?", project));
        assertEquals(0, BigDecimal.ZERO.compareTo(invoiceOf(invoiceA).path("balance").decimalValue()));
        assertEquals(0, new BigDecimal("1300").compareTo(invoiceOf(invoiceB).path("balance").decimalValue()));

        // Owed: 1,300 on B, not due today, 5 days late on day 45.
        JsonNode now = owed(project, today).get(0);
        assertEquals(0, new BigDecimal("3300").compareTo(now.path("invoiced").decimalValue()));
        assertEquals(0, new BigDecimal("2000").compareTo(now.path("received").decimalValue()));
        assertEquals(0, new BigDecimal("1300").compareTo(now.path("balance").decimalValue()));
        assertEquals(0, new BigDecimal("1300").compareTo(now.path("notDue").decimalValue()));
        JsonNode late = owed(project, today.plusDays(45)).get(0);
        assertEquals(0, new BigDecimal("1300").compareTo(late.path("days1To30").decimalValue()));
        assertEquals(0, BigDecimal.ZERO.compareTo(late.path("notDue").decimalValue()));
        assertEquals(1, late.path("openInvoices").asInt());
        assertEquals(today.plusDays(40).toString(), late.path("oldestOpenDueDate").asText());
        assertEquals(0, new BigDecimal("1300").compareTo(owed(project, today.plusDays(140)).get(0).path("over90").decimalValue()));

        // A paid invoice is not cancelled while the payment is on it.
        call(DEMO_OWNER, post("/sales-invoices/" + invoiceA + "/cancel"), Map.of("reason", "Wrong price"), 409);

        // 5,000 paid ahead stays on no invoice, then fills B; a repeat of the apply changes nothing.
        JsonNode p2 = call(DEMO_OWNER, post("/customer-payments"), payment(project, bakery, "5000", List.of()), 200);
        String p2Path = "/customer-payments/" + p2.path("paymentId").asText();
        assertEquals(0, new BigDecimal("5000").compareTo(p2.path("unapplied").decimalValue()));
        assertEquals(0, new BigDecimal("5000").compareTo(owed(project, today).get(0).path("unapplied").decimalValue()));
        Map<String, Object> apply = new HashMap<>(Map.of("requestId", UUID.randomUUID().toString()));
        JsonNode applied = call(DEMO_OWNER, post(p2Path + "/allocations"), apply, 200);
        assertEquals(0, new BigDecimal("3700").compareTo(applied.path("unapplied").decimalValue()));
        call(DEMO_OWNER, post(p2Path + "/allocations"), apply, 200);
        assertEquals(3, count("select count(*) from payment_allocation where project_id = ?", project));
        assertEquals(0, BigDecimal.ZERO.compareTo(invoiceOf(invoiceB).path("balance").decimalValue()));

        // A new invoice takes what is left by name; then nothing is open to fill.
        String invoiceC = invoice(project, bakery, setup.shipments.get(2), today).path("invoiceId").asText();
        call(DEMO_OWNER, post(p2Path + "/allocations"), Map.of("requestId", UUID.randomUUID().toString(),
            "allocations", List.of(share(invoiceC, "3301"))), 409);
        JsonNode named = call(DEMO_OWNER, post(p2Path + "/allocations"), Map.of("requestId", UUID.randomUUID().toString(),
            "allocations", List.of(share(invoiceC, "3300"))), 200);
        assertEquals(0, new BigDecimal("400").compareTo(named.path("unapplied").decimalValue()));
        call(DEMO_OWNER, post(p2Path + "/allocations"), Map.of("requestId", UUID.randomUUID().toString()), 409);
        JsonNode settled = owed(project, today).get(0);
        assertEquals(0, BigDecimal.ZERO.compareTo(settled.path("balance").decimalValue()));
        assertEquals(0, new BigDecimal("400").compareTo(settled.path("unapplied").decimalValue()));
        assertBalancesAddUp(project, today);

        // Cancelling the first payment, with a reason, makes A and B owed again; A can be cancelled then.
        String p1Path = "/customer-payments/" + p1.path("paymentId").asText();
        call(DEMO_OWNER, post(p1Path + "/cancel"), Map.of("reason", " "), 400);
        call(viewer, post(p1Path + "/cancel"), Map.of("reason", "Bounced"), 403);
        JsonNode cancelled = call(DEMO_OWNER, post(p1Path + "/cancel"), Map.of("reason", "Bounced"), 200);
        assertEquals("cancelled", cancelled.path("status").asText());
        assertFalse(cancelled.path("allocations").get(0).path("live").asBoolean());
        assertEquals(0, BigDecimal.ZERO.compareTo(cancelled.path("allocated").decimalValue()));
        call(DEMO_OWNER, post(p1Path + "/cancel"), Map.of("reason", "again"), 200);
        call(DEMO_OWNER, post(p1Path + "/allocations"), Map.of("requestId", UUID.randomUUID().toString()), 409);
        assertEquals(0, new BigDecimal("1100").compareTo(invoiceOf(invoiceA).path("balance").decimalValue()));
        assertEquals(0, new BigDecimal("900").compareTo(invoiceOf(invoiceB).path("balance").decimalValue()));
        assertEquals(2, count("select count(*) from payment_allocation where project_id = ? and released_at is not null", project));
        call(DEMO_OWNER, post("/sales-invoices/" + invoiceA + "/cancel"), Map.of("reason", "Wrong price"), 200);

        // B 2,200 + C 3,300 issued, 1,300 + 3,300 received: 900 owed and 400 on no invoice.
        JsonNode last = owed(project, today).get(0);
        assertEquals(0, new BigDecimal("5500").compareTo(last.path("invoiced").decimalValue()));
        assertEquals(0, new BigDecimal("4600").compareTo(last.path("received").decimalValue()));
        assertEquals(0, new BigDecimal("900").compareTo(last.path("balance").decimalValue()));
        assertEquals(0, new BigDecimal("400").compareTo(last.path("unapplied").decimalValue()));
        assertBalancesAddUp(project, today);
        assertEquals(2, call(viewer, get("/customer-payments").param("projectId", project), null, 200).size());
        call("unrelated-user", get("/receivables").param("projectId", project), null, 403);
    }

    @Test
    void twoPaymentsAtOnceDoNotFillTheSameBalanceTwice() throws Exception {
        Setup setup = setup(1);
        String invoiceId = invoice(setup.project, setup.customer, setup.shipments.get(0), setup.today).path("invoiceId").asText();
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Future<JsonNode>> both = new ArrayList<>();
            for (int i = 0; i < 2; i++) {
                both.add(pool.submit(() -> {
                    start.await(10, TimeUnit.SECONDS);
                    return call(DEMO_OWNER, post("/customer-payments"), payment(setup.project, setup.customer, "1100", null), 200);
                }));
            }
            start.countDown();
            BigDecimal allocated = BigDecimal.ZERO;
            for (Future<JsonNode> one : both) {
                allocated = allocated.add(one.get(60, TimeUnit.SECONDS).path("allocated").decimalValue());
            }
            // One fills the invoice; the other finds nothing open and stays on no invoice.
            assertEquals(0, new BigDecimal("1100").compareTo(allocated));
        } finally {
            pool.shutdownNow();
        }
        assertEquals(0, BigDecimal.ZERO.compareTo(invoiceOf(invoiceId).path("balance").decimalValue()));
        JsonNode owed = owed(setup.project, setup.today).get(0);
        assertEquals(0, BigDecimal.ZERO.compareTo(owed.path("balance").decimalValue()));
        assertEquals(0, new BigDecimal("1100").compareTo(owed.path("unapplied").decimalValue()));
    }

    /** What customers owe adds up to the issued totals less the live allocations, and each row's ages add up to its balance. */
    private void assertBalancesAddUp(String project, LocalDate on) throws Exception {
        BigDecimal issued = jdbc.queryForObject("select coalesce(sum(total_amount),0) from sales_invoice where project_id = ? and status = 'issued'",
            BigDecimal.class, project);
        BigDecimal live = jdbc.queryForObject("select coalesce(sum(amount),0) from payment_allocation where project_id = ? and released_at is null",
            BigDecimal.class, project);
        BigDecimal owed = BigDecimal.ZERO;
        for (JsonNode row : owed(project, on)) {
            BigDecimal aged = BigDecimal.ZERO;
            for (String bucket : List.of("notDue", "days1To30", "days31To60", "days61To90", "over90")) {
                aged = aged.add(row.path(bucket).decimalValue());
            }
            assertEquals(0, row.path("balance").decimalValue().compareTo(aged));
            owed = owed.add(row.path("balance").decimalValue());
        }
        assertEquals(0, issued.subtract(live).compareTo(owed));
        assertTrue(owed.signum() >= 0);
    }

    private record Setup(String tag, String project, LocalDate today, String customer, List<String> shipments) {
    }

    /** A project with its company details and a customer on 30 days, and shipments of 1, 2, 3... at 1,000 each. */
    private Setup setup(int shipments) throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Payments " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        call(DEMO_OWNER, put("/billing-profiles/" + project), new HashMap<>(Map.of("companyName", "Mill Works " + tag,
            "businessNumber", "123-45-67891")), 200);
        Map<String, Object> bakeryBody = new HashMap<>(Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true));
        bakeryBody.put("paymentTermsDays", 30);
        String bakery = call(DEMO_OWNER, post("/partners"), bakeryBody, 200).path("partnerId").asText();
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "PY-BREAD-" + tag, "itemName", "bread " + tag,
            "itemType", "finished_good", "unitId", "unit_kg"), 200).path("itemId").asText();
        String stock = call(DEMO_OWNER, post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 100,
            "location", "FG"), 200).path("inventoryId").asText();
        JsonNode order = call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", 50, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        call(DEMO_OWNER, post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        List<String> shipped = new ArrayList<>();
        for (int i = 1; i <= shipments; i++) {
            shipped.add(call(DEMO_OWNER, post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
                "requestId", UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(),
                    "inventoryId", stock, "quantity", i))), 200).path("shipmentId").asText());
        }
        return new Setup(tag, project, today, bakery, shipped);
    }

    private JsonNode invoice(String project, String customer, String shipment, LocalDate on) throws Exception {
        return call(DEMO_OWNER, post("/sales-invoices"), Map.of("projectId", project, "partnerId", customer, "shipmentIds", List.of(shipment),
            "issueDate", on.toString(), "taxType", "taxable", "requestId", UUID.randomUUID().toString()), 200);
    }

    private static Map<String, Object> payment(String project, String customer, String amount, List<Map<String, Object>> allocations) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", customer, "receivedOn",
            LocalDate.now().toString(), "amount", new BigDecimal(amount), "method", "bank_transfer", "reference", "BAKERY",
            "requestId", UUID.randomUUID().toString()));
        body.put("allocations", allocations);
        return body;
    }

    private static Map<String, Object> share(String invoiceId, String amount) {
        return Map.of("invoiceId", invoiceId, "amount", new BigDecimal(amount));
    }

    private JsonNode invoiceOf(String invoiceId) throws Exception {
        return call(DEMO_OWNER, get("/sales-invoices/" + invoiceId), null, 200);
    }

    private JsonNode owed(String project, LocalDate on) throws Exception {
        return call(DEMO_OWNER, get("/receivables").param("projectId", project).param("asOf", on.toString()), null, 200);
    }

    private int count(String sql, String argument) {
        Integer found = jdbc.queryForObject(sql, Integer.class, argument);
        return found == null ? 0 : found;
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
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
