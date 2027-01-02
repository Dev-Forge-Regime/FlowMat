package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * A month's invoices and statements in one go (docs/architecture/adr/ADR-125-month-end-batch.md): what waits and what cannot be
 * invoiced, a refused customer that stops no other, a repeat, and two people at once who bill nothing twice.
 */
@AutoConfigureMockMvc
class MonthInvoiceIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    @Autowired private PlatformTransactionManager transactions;

    private final String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    private String project;
    private String item;
    private String stock;
    private YearMonth month;
    private LocalDate lastDay;
    private String bakery;
    private String cafe;
    private String deli;

    @BeforeEach
    void threeCustomersOfAMonth() throws Exception {
        project = ok(post("/projects"), Map.of("projectName", "Month " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        month = YearMonth.from(calendar.today(project)).minusMonths(1);
        lastDay = month.atEndOfMonth();
        item = ok(post("/items"), Map.of("projectId", project, "itemCode", "MI-" + tag, "itemName", "Bread", "itemType", "finished_good",
            "unitId", "unit_kg")).path("itemId").asText();
        stock = ok(post("/inventories"), Map.of("projectId", project, "itemId", item, "quantity", 1000, "location", "FG"))
            .path("inventoryId").asText();
        bakery = customer("A Bakery");
        cafe = customer("B Cafe");
        deli = customer("C Deli");
        Map<String, Object> company = new HashMap<>(Map.of("companyName", "Mill " + tag, "businessNumber", "123-45-67891"));
        company.put("expectedVersion", null);
        ok(put("/billing-profiles/" + project), company);
    }

    @Test
    void eachCustomerGetsOneInvoiceAndARefusedOneStopsNoOther() throws Exception {
        String a1 = ship(bakery, month.atDay(3), "3", "1234.5");
        String a2 = ship(bakery, month.atDay(20), "2.5", "999.99");
        String old = ship(bakery, month.minusMonths(2).atDay(5), "1", "500");
        String b1 = ship(cafe, month.atDay(7), "1", "1000");
        String c1 = ship(deli, month.atDay(8), "1", "2000");
        String free = customer("D Free");
        ship(free, month.atDay(8), "1", "0");

        JsonNode waiting = ok(waiting(), null);
        assertThat(waiting.path("lastDay").asText()).isEqualTo(lastDay.toString());
        assertThat(waiting.path("companyKnown").asBoolean()).isTrue();
        assertThat(waiting.path("earlierShipments").asInt()).isEqualTo(1);
        assertThat(waiting.path("earliestMonth").asText()).isEqualTo(month.minusMonths(2).toString());
        assertThat(waiting.path("customers").findValuesAsText("partnerId")).containsExactly(bakery, cafe, deli, free);
        JsonNode first = waiting.path("customers").get(0);
        assertThat(first.path("supplyAmount").decimalValue()).isEqualByComparingTo("6204");
        assertThat(first.path("taxType").asText()).isEqualTo("taxable");
        assertThat(ids(first)).containsExactly(a1, a2).doesNotContain(old);
        assertThat(first.path("blocked").isNull()).isTrue();
        assertThat(waiting.path("customers").get(3).path("blocked").asText()).isEqualTo("nothing_to_charge");

        // Between the look and the sending, the cafe's shipment is invoiced by hand and the deli's is cancelled.
        ok(post("/sales-invoices"), Map.of("projectId", project, "partnerId", cafe, "shipmentIds", List.of(b1), "issueDate",
            lastDay.toString(), "taxType", "exempt", "requestId", "by-hand"));
        ok(post("/sales-shipments/" + c1 + "/cancel"), Map.of("reason", "Wrong truck"));
        String c2 = ship(deli, month.atDay(9), "1", "3000");
        // Refused ones first, so that they are seen not to stop the last.
        Map<String, Object> batch = batch("batch-1", row(cafe, "taxable", b1), row(deli, "taxable", c1, c2), row("nobody", "taxable", a1),
            row(free, "vat", a1), row(bakery, "taxable", a2, a1));
        JsonNode result = ok(post("/sales-invoices/month-end"), batch);
        assertThat(result.path("issued").asInt()).isEqualTo(1);
        assertThat(result.path("skipped").asInt()).isEqualTo(4);
        JsonNode rows = result.path("rows");
        assertThat(rows.findValuesAsText("reason")).startsWith("already_invoiced", "shipment_cancelled", "refused", "refused");
        assertThat(rows.get(0).path("message").asText()).contains("already on an invoice");
        JsonNode done = rows.get(4);
        assertThat(done.path("outcome").asText()).isEqualTo("issued");
        // The same rounding as an invoice issued alone: 3,704 + 2,500 supply and 620 tax.
        assertThat(done.path("totalAmount").decimalValue()).isEqualByComparingTo("6824");
        assertThat(ok(get("/sales-invoices/" + done.path("invoiceId").asText()), null).path("issueDate").asText()).isEqualTo(lastDay.toString());
        // The deli's other shipment was not billed without the one it was shown with.
        assertThat(onInvoice(c2)).isZero();

        // Sent again, the bakery gets no second invoice, and what was refused is still told.
        JsonNode again = ok(post("/sales-invoices/month-end"), batch);
        assertThat(again.path("rows").get(4).path("invoiceId").asText()).isEqualTo(done.path("invoiceId").asText());
        assertThat(invoiceCount()).isEqualTo(2);
        // The same id for other shipments is told apart, and so is one cancelled meanwhile.
        assertThat(ok(post("/sales-invoices/month-end"), batch("batch-1", row(bakery, "taxable", old))).path("rows").get(0)
            .path("reason").asText()).isEqualTo("refused");
        ok(post("/sales-invoices/" + done.path("invoiceId").asText() + "/cancel"), Map.of("reason", "Wrong price"));
        assertThat(ok(post("/sales-invoices/month-end"), batch).path("rows").get(4).path("reason").asText()).isEqualTo("cancelled_since");

        // The cafe was last invoiced as exempt, so its next month starts from that.
        ship(cafe, month.atDay(25), "1", "100");
        assertThat(ok(waiting(), null).path("customers").get(1).path("taxType").asText()).isEqualTo("exempt");
    }

    @Test
    void nothingIsToldOfAnotherProjectsShipment() throws Exception {
        String theirs = ship(bakery, month.atDay(3), "1", "1000");
        ok(post("/sales-invoices/month-end"), batch("theirs", row(bakery, "taxable", theirs)));
        threeCustomersOfAMonth();
        // Invoiced there, and not there at all: here both are only no shipment of this customer's.
        JsonNode rows = ok(post("/sales-invoices/month-end"), batch("probe", row(bakery, "taxable", theirs), row(cafe, "taxable", "no-such")))
            .path("rows");
        assertThat(rows.findValuesAsText("reason")).containsExactly("refused", "refused");
        assertThat(rows.get(0).path("message").asText()).startsWith("Choose shipments to A Bakery");
        assertThat(rows.get(1).path("message").asText()).startsWith("Choose shipments to B Cafe");
    }

    @Test
    void twoPeopleAtOnceBillNothingTwice() throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();
        List<String> sent = new ArrayList<>();
        for (int at = 0; at < 6; at++) {
            String partner = customer("Two " + at);
            String shipment = ship(partner, month.atDay(2 + at), "1", "1000");
            sent.add(shipment);
            rows.add(row(partner, "taxable", shipment));
        }
        List<Map<String, Object>> backwards = new ArrayList<>(rows);
        java.util.Collections.reverse(backwards);

        List<CompletableFuture<JsonNode>> both = new ArrayList<>();
        // The billing lock is held from a third connection until both wait on it, so neither simply runs after the other.
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            jdbc.queryForList("select 1 from pg_advisory_xact_lock(hashtext(?))", "sales-invoice|" + project);
            for (List<Map<String, Object>> one : List.of(rows, backwards)) {
                both.add(CompletableFuture.supplyAsync(() -> {
                    try {
                        return ok(post("/sales-invoices/month-end"), Map.of("projectId", project, "issueDate", lastDay.toString(),
                            "customers", one, "requestId", UUID.randomUUID().toString()));
                    } catch (Exception failure) {
                        throw new IllegalStateException(failure);
                    }
                }));
            }
            untilTwoWait();
        });
        JsonNode one = both.get(0).get(60, TimeUnit.SECONDS);
        JsonNode other = both.get(1).get(60, TimeUnit.SECONDS);

        assertThat(one.path("issued").asInt() + other.path("issued").asInt()).isEqualTo(6);
        assertThat(one.path("skipped").asInt() + other.path("skipped").asInt()).isEqualTo(6);
        for (JsonNode result : List.of(one, other)) {
            for (JsonNode row : result.path("rows")) {
                if ("skipped".equals(row.path("outcome").asText())) {
                    assertThat(row.path("reason").asText()).isEqualTo("already_invoiced");
                }
            }
        }
        assertThat(invoiceCount()).isEqualTo(6);
        for (String shipment : sent) {
            assertThat(onInvoice(shipment)).isEqualTo(1);
        }
        assertThat(jdbc.queryForObject("select count(distinct invoice_number) from sales_invoice where project_id = ?", Integer.class, project))
            .isEqualTo(6);
    }

    @Test
    void aClosedMonthAndWhoMayNotWriteGetNothing() throws Exception {
        String a1 = ship(bakery, month.atDay(3), "1", "1000");
        ok(post("/period-closes"), Map.of("projectId", project, "throughMonth", month.toString(), "requestId", "close-1"));
        JsonNode closed = ok(post("/sales-invoices/month-end"), batch("closed", row(bakery, "taxable", a1)));
        assertThat(closed.path("rows").get(0).path("message").asText()).startsWith("Closed through " + month);
        assertThat(invoiceCount()).isZero();

        send(DEMO_OWNER, post("/sales-invoices/month-end"), batch("x".repeat(50), row(bakery, "taxable", a1)), 400);
        send(DEMO_OWNER, post("/sales-invoices/month-end"), batch("twice", row(bakery, "taxable", a1), row(bakery, "exempt", a1)), 400);
        send(DEMO_OWNER, post("/sales-invoices/month-end"), batch("none"), 400);
        send(DEMO_OWNER, get("/sales-invoices/month-end").param("projectId", project).param("month", "last"), null, 400);
        send("unrelated-user", waiting(), null, 403);
        send("unrelated-user", post("/sales-invoices/month-end"), batch("x", row(bakery, "taxable", a1)), 403);
    }

    @Test
    void everyCustomersStatementIsTheOneItsLedgerTells() throws Exception {
        String a1 = ship(bakery, month.minusMonths(1).atDay(3), "1", "1000");
        String b1 = ship(cafe, month.atDay(3), "1", "2000");
        LocalDate before = month.minusMonths(1).atEndOfMonth();
        ok(post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery, "shipmentIds", List.of(a1), "issueDate",
            before.toString(), "taxType", "taxable", "requestId", "a"));
        ok(post("/sales-invoices/month-end"), batch("b", row(cafe, "taxable", b1)));
        ok(post("/customer-payments"), Map.of("projectId", project, "partnerId", cafe, "receivedOn", month.atDay(28).toString(),
            "amount", 500, "method", "cash", "requestId", "p"));

        JsonNode all = ok(get("/partner-ledger/statements").param("projectId", project).param("from", month.atDay(1).toString())
            .param("to", lastDay.toString()), null);
        // The bakery did nothing this month and still owes; the deli owes nothing and is only counted.
        assertThat(all.path("statements").findValuesAsText("partnerId")).containsExactly(bakery, cafe);
        assertThat(all.path("nothing").asInt()).isEqualTo(1);
        assertThat(all.path("statements").get(0).path("closingBalance").decimalValue()).isEqualByComparingTo("1100");
        for (JsonNode one : all.path("statements")) {
            JsonNode ledger = ok(get("/partner-ledger").param("projectId", project).param("partnerId", one.path("partnerId").asText())
                .param("side", "receivable").param("from", month.atDay(1).toString()).param("to", lastDay.toString()), null);
            for (String same : List.of("partnerName", "openingBalance", "entries", "closingBalance")) {
                assertThat(one.path(same)).as(same).isEqualTo(ledger.path(same));
            }
        }
        send("unrelated-user", get("/partner-ledger/statements").param("projectId", project), null, 403);
        send(DEMO_OWNER, get("/partner-ledger/statements").param("projectId", project).param("from", "2041-02-01").param("to", "2041-01-01"),
            null, 400);
    }

    private MockHttpServletRequestBuilder waiting() {
        return get("/sales-invoices/month-end").param("projectId", project).param("month", month.toString());
    }

    private static List<String> ids(JsonNode customer) {
        return customer.path("shipments").findValuesAsText("shipmentId");
    }

    private static Map<String, Object> row(String partner, String taxType, String... shipments) {
        return Map.of("partnerId", partner, "taxType", taxType, "shipmentIds", List.of(shipments));
    }

    @SafeVarargs
    private Map<String, Object> batch(String requestId, Map<String, Object>... rows) {
        return Map.of("projectId", project, "issueDate", lastDay.toString(), "customers", List.of(rows), "requestId", requestId);
    }

    private void untilTwoWait() {
        long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
        while (System.nanoTime() < end) {
            Integer waiting = jdbc.queryForObject("select count(*) from pg_locks where locktype = 'advisory' and not granted", Integer.class);
            if (waiting != null && waiting >= 2) return;
            try {
                Thread.sleep(50);
            } catch (InterruptedException stopped) {
                Thread.currentThread().interrupt();
                return;
            }
        }
        throw new AssertionError("The two batches did not come to wait for the lock.");
    }

    private int invoiceCount() {
        return jdbc.queryForObject("select count(*) from sales_invoice where project_id = ?", Integer.class, project);
    }

    /** How many standing invoices have the shipment on a line. */
    private int onInvoice(String shipment) {
        return jdbc.queryForObject("select count(*) from sales_invoice_line l join sales_invoice i on i.invoice_id = l.invoice_id "
            + "where l.shipment_id = ? and i.status = 'issued'", Integer.class, shipment);
    }

    private String customer(String name) throws Exception {
        return ok(post("/partners"), Map.of("projectId", project, "partnerName", name + " " + tag, "customer", true)).path("partnerId").asText();
    }

    private String ship(String partner, LocalDate on, String quantity, String price) throws Exception {
        JsonNode order = ok(post("/sales-orders"), Map.of("projectId", project, "partnerId", partner, "orderDate", on.toString(), "lines",
            List.of(Map.of("itemId", item, "quantity", new BigDecimal(quantity), "unitPrice", new BigDecimal(price)))));
        String orderId = order.path("salesOrderId").asText();
        ok(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0));
        return ok(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", on.toString(), "requestId",
            UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(),
                "inventoryId", stock, "quantity", new BigDecimal(quantity))))).path("shipmentId").asText();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return send(DEMO_OWNER, request, body, 200);
    }

    private JsonNode send(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
        assertThat(response.getStatus()).as(parsed.path("message").asText()).isEqualTo(expected);
        return parsed.path("data");
    }
}
