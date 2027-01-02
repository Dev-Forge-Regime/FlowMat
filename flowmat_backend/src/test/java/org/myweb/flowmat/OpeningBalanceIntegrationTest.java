package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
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
 * What was owed before the company moved in (docs/architecture/adr/ADR-126-opening-balances.md): it is owed, aged and paid as any
 * invoice, and is in no sale, purchase, tax or stock figure; the same sheet twice or from two people comes to the same.
 */
@AutoConfigureMockMvc
class OpeningBalanceIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    @Autowired private PlatformTransactionManager transactions;

    private final String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    private String project;
    private LocalDate asOf;
    private String bakery;
    private String cafe;
    private String mill;

    @BeforeEach
    void aCompanyThatMovesIn() throws Exception {
        project = ok(post("/projects"), Map.of("projectName", "Moving " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        asOf = calendar.today(project).minusDays(10);
        bakery = partner(Map.of("partnerName", "Bakery", "partnerCode", "C-1", "customer", true, "paymentTermsDays", 30));
        cafe = partner(Map.of("partnerName", "Cafe", "businessNumber", "220-81-62517", "customer", true));
        mill = partner(Map.of("partnerName", "Mill", "supplier", true));
    }

    @Test
    void whatCustomersOwedIsPaidAndAgedAndIsNoSale() throws Exception {
        List<Map<String, String>> sheet = List.of(
            row("partnerCode", "c-1", "amount", "1,100,000", "date", asOf.minusDays(50).toString(), "dueDate", asOf.minusDays(20).toString(),
                "reference", "OLD-7"),
            row("partnerCode", "C-1", "amount", "300000원"),
            row("businessNumber", "2208162517", "partnerName", "Cafe Ltd", "amount", "50000", "dueDate", asOf.minusDays(40).toString()),
            row("partnerName", "Nobody", "amount", "10"),
            row("partnerName", "Mill", "amount", "10"),
            row("partnerName", "Cafe", "amount", "-10"),
            row("partnerName", "Cafe", "amount", "0"),
            row("partnerName", "Cafe", "amount", "12.5"),
            row("partnerName", "Cafe", "amount", "10", "date", asOf.plusDays(1).toString()),
            row("partnerCode", "C-1", "amount", "300,000"),
            row("partnerCode", "C-1", "amount", " "));
        JsonNode look = enter("receivable", sheet, true, null, 200);
        assertThat(look.path("rows").findValuesAsText("outcome")).containsExactly("entered", "entered", "entered", "refused", "refused",
            "refused", "nothing", "refused", "refused", "already", "nothing");
        assertThat(look.path("entered").asInt()).isEqualTo(3);
        assertThat(look.path("refused").asInt()).isEqualTo(5);
        assertThat(look.path("totalAmount").decimalValue()).isEqualByComparingTo("1450000");
        assertThat(look.path("rows").get(0).path("number").isNull()).isTrue();
        assertThat(count("sales_invoice")).isZero();

        // The company's details first, as every invoice keeps them.
        enter("receivable", sheet, false, "sheet", 409);
        company();
        JsonNode done = enter("receivable", sheet, false, "sheet", 200);
        assertThat(done.path("rows").get(0).path("number").asText()).isEqualTo("OPR-0001");
        // Bakery's 30 days from the last day of the old books; the cafe's one line was past due already, and is dated so.
        assertThat(done.path("rows").get(1).path("dueDate").asText()).isEqualTo(asOf.plusDays(30).toString());
        assertThat(done.path("rows").get(2).path("date").asText()).isEqualTo(asOf.minusDays(40).toString());
        // A lost answer sent again tells the same, and the sheet under another id finds them there.
        assertThat(enter("receivable", sheet, false, "sheet", 200).path("rows").get(0)).isEqualTo(done.path("rows").get(0));
        assertThat(enter("receivable", sheet, false, "again", 200).path("entered").asInt()).isZero();
        assertThat(enter("receivable", List.of(row("partnerCode", "C-1", "amount", "5", "reference", "old-7")), false, "other", 200)
            .path("rows").get(0).path("message").asText()).contains("is there already with another amount");
        assertThat(count("sales_invoice")).isEqualTo(3);

        JsonNode owed = ok(get("/receivables").param("projectId", project).param("asOf", asOf.toString()), null);
        assertThat(owed.get(0).path("partnerId").asText()).isEqualTo(bakery);
        assertThat(owed.get(0).path("balance").decimalValue()).isEqualByComparingTo("1400000");
        assertThat(owed.get(0).path("days1To30").decimalValue()).isEqualByComparingTo("1100000");
        assertThat(owed.get(1).path("days31To60").decimalValue()).isEqualByComparingTo("50000");

        // Money received goes on the one that fell due first.
        ok(post("/customer-payments"), Map.of("projectId", project, "partnerId", bakery, "receivedOn", asOf.plusDays(1).toString(),
            "amount", 1200000, "method", "bank_transfer", "requestId", "paid"));
        JsonNode list = ok(get("/opening-balances").param("projectId", project).param("side", "receivable"), null);
        assertThat(list.findValuesAsText("number")).containsExactly("OPR-0003", "OPR-0002", "OPR-0001");
        assertThat(list.get(2).path("balance").decimalValue()).isEqualByComparingTo("0");
        assertThat(list.get(1).path("balance").decimalValue()).isEqualByComparingTo("200000");
        assertThat(list.get(2).path("reference").asText()).isEqualTo("OLD-7");

        JsonNode ledger = ok(get("/partner-ledger").param("projectId", project).param("partnerId", bakery).param("side", "receivable"), null);
        assertThat(ledger.path("entries").findValuesAsText("kind")).containsExactly("opening_balance", "opening_balance", "payment");
        assertThat(ledger.path("entries").get(0).path("relatedNumber").asText()).isEqualTo("OLD-7");
        assertThat(ledger.path("closingBalance").decimalValue()).isEqualByComparingTo("200000");

        // The statements printed for all customers have them: as entries of their period, and carried forward after it.
        JsonNode statement = statement(asOf.minusDays(60), calendar.today(project));
        assertThat(statement.path("entries")).isEqualTo(ledger.path("entries"));
        assertThat(statement.path("closingBalance").decimalValue()).isEqualByComparingTo("200000");
        assertThat(statement(asOf.plusDays(1), calendar.today(project)).path("openingBalance").decimalValue()).isEqualByComparingTo("1400000");

        // No sale and no tax came of them, and the books are only told of the money.
        assertNoTrade("sales", "/sales-invoices/supply-totals");
        String from = asOf.minusDays(60).toString();
        String to = calendar.today(project).toString();
        assertThat(text(get("/sales-invoices/tax-export").param("projectId", project).param("from", from).param("to", to))).doesNotContain("OPR-");
        String books = text(get("/accounting-export").param("projectId", project).param("from", from).param("to", to));
        assertThat(books).contains("RCV-0001").doesNotContain("매출 OPR-");

        // No lines, so no credit note; cancelled it can be entered again, and its number and id are not used twice.
        String second = list.get(0).path("invoiceId").asText();
        send(DEMO_OWNER, post("/sales-credit-notes"), Map.of("invoiceId", second, "issueDate", to, "reason", "x", "returnIds", List.of("r"),
            "requestId", "cn"), 409);
        ok(post("/sales-invoices/" + second + "/cancel"), Map.of("reason", "Wrong amount"));
        assertThat(enter("receivable", sheet, false, "sheet", 200).path("rows").get(2).path("outcome").asText()).isEqualTo("refused");
        assertThat(enter("receivable", sheet, false, "third", 200).path("rows").get(2).path("number").asText()).isEqualTo("OPR-0004");
    }

    @Test
    void whatWasOwedToSuppliersIsPaidAndIsNoPurchase() throws Exception {
        JsonNode done = enter("payable", List.of(row("partnerName", "mill", "amount", "70000", "reference", "M-1"),
            row("partnerName", "Mill", "amount", "30000", "reference", "M-2"), row("partnerName", "Bakery", "amount", "1")), false, "ap", 200);
        assertThat(done.path("rows").findValuesAsText("outcome")).containsExactly("entered", "entered", "refused");
        assertThat(done.path("rows").get(1).path("number").asText()).isEqualTo("OPP-0002");
        ok(post("/supplier-payments"), Map.of("projectId", project, "partnerId", mill, "paidOn", asOf.toString(), "amount", 80000,
            "method", "bank_transfer", "requestId", "paid"));
        JsonNode owed = ok(get("/payables").param("projectId", project), null);
        assertThat(owed.get(0).path("balance").decimalValue()).isEqualByComparingTo("20000");
        JsonNode list = ok(get("/opening-balances").param("projectId", project).param("side", "payable"), null);
        assertThat(list.get(0).path("reference").asText()).isEqualTo("M-2");
        assertNoTrade("purchase", "/purchase-invoices/supply-totals");
        String books = text(get("/accounting-export").param("projectId", project).param("from", asOf.minusDays(60).toString())
            .param("to", calendar.today(project).toString()));
        assertThat(books).contains("PAY-0001").doesNotContain("매입 OPP-");
        // One that money is on stays until the payment is cancelled, as any invoice.
        send(DEMO_OWNER, post("/purchase-invoices/" + list.get(0).path("invoiceId").asText() + "/cancel"), Map.of("reason", "x"), 409);
    }

    @Test
    void twoPeopleWithTheSameSheetEnterItOnce() throws Exception {
        company();
        List<Map<String, String>> sheet = new ArrayList<>();
        for (int at = 0; at < 20; at++) {
            sheet.add(row("partnerCode", "C-1", "amount", "1000", "reference", "R-" + at));
        }
        List<CompletableFuture<JsonNode>> both = new ArrayList<>();
        // Held from a third connection until both wait, so neither simply runs after the other.
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            jdbc.queryForList("select 1 from pg_advisory_xact_lock(hashtext(?))", "sales-invoice|" + project);
            for (String id : List.of("one", "two")) {
                both.add(CompletableFuture.supplyAsync(() -> {
                    try {
                        return enter("receivable", sheet, false, id, 200);
                    } catch (Exception failure) {
                        throw new IllegalStateException(failure);
                    }
                }));
            }
            untilTwoWait();
        });
        List<Integer> entered = new ArrayList<>();
        for (CompletableFuture<JsonNode> one : both) entered.add(one.get(60, TimeUnit.SECONDS).path("entered").asInt());
        assertThat(entered).containsExactlyInAnyOrder(20, 0);
        assertThat(count("sales_invoice")).isEqualTo(20);
    }

    @Test
    void aClosedMonthAndWrongRequestsAreRefused() throws Exception {
        company();
        LocalDate old = asOf.minusMonths(2);
        String standing = "/sales-invoices/" + invoiceOf(enter("receivable", List.of(row("partnerCode", "C-1", "amount", "9", "date",
            old.toString())), false, "before", 200)) + "/cancel";
        ok(post("/period-closes"), Map.of("projectId", project, "throughMonth", java.time.YearMonth.from(old).toString(), "requestId", "c"));
        JsonNode closed = enter("receivable", List.of(row("partnerCode", "C-1", "amount", "1", "date", old.toString()),
            row("partnerCode", "C-1", "amount", "2")), false, "closed", 200);
        assertThat(closed.path("rows").findValuesAsText("outcome")).containsExactly("refused", "entered");
        assertThat(closed.path("rows").get(0).path("message").asText()).startsWith("Closed through");
        // Nor is one of a closed month cancelled, until the owner opens the month.
        send(DEMO_OWNER, post(standing), Map.of("reason", "Wrong"), 409);
        ok(post("/period-closes/reopen"), Map.of("projectId", project, "reason", "Wrong opening balance", "requestId", "r"));
        ok(post(standing), Map.of("reason", "Wrong"));

        enter("both", List.of(row("partnerCode", "C-1", "amount", "1")), true, null, 400);
        enter("receivable", List.of(), true, null, 400);
        enter("receivable", List.of(row("partnerCode", "C-1", "amount", "1")), false, null, 400);
        send("unrelated-user", get("/opening-balances").param("projectId", project).param("side", "payable"), null, 403);
    }

    private JsonNode statement(LocalDate from, LocalDate to) throws Exception {
        for (JsonNode one : ok(get("/partner-ledger/statements").param("projectId", project).param("from", from.toString())
            .param("to", to.toString()), null).path("statements")) {
            if (bakery.equals(one.path("partnerId").asText())) return one;
        }
        throw new AssertionError("The bakery has no statement.");
    }

    private String invoiceOf(JsonNode entered) {
        return jdbc.queryForObject("select invoice_id from sales_invoice where project_id = ? and invoice_number = ?", String.class, project,
            entered.path("rows").get(0).path("number").asText());
    }

    private void assertNoTrade(String side, String totals) throws Exception {
        String from = asOf.minusDays(60).toString();
        String to = calendar.today(project).toString();
        assertThat(ok(get(totals).param("projectId", project).param("from", from).param("to", to), null).path("supplyAmount").decimalValue())
            .isEqualByComparingTo("0");
        assertThat(ok(get("/trade-status").param("projectId", project).param("side", side).param("from", from).param("to", to)
            .param("by", "partner"), null).path("rows")).isEmpty();
        assertThat(jdbc.queryForObject("select count(*) from inventory_transaction where project_id = ?", Integer.class, project)).isZero();
    }

    private static Map<String, String> row(String... cells) {
        Map<String, String> row = new HashMap<>();
        for (int at = 0; at < cells.length; at += 2) row.put(cells[at], cells[at + 1]);
        return row;
    }

    private JsonNode enter(String side, List<Map<String, String>> rows, boolean dryRun, String requestId, int expected) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "side", side, "asOf", asOf.toString(), "rows", rows,
            "dryRun", dryRun));
        body.put("requestId", requestId);
        return send(DEMO_OWNER, post("/opening-balances"), body, expected);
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
        throw new AssertionError("The two entries did not come to wait for the lock.");
    }

    private void company() throws Exception {
        Map<String, Object> company = new HashMap<>(Map.of("companyName", "Mill Works " + tag, "businessNumber", "123-45-67891"));
        company.put("expectedVersion", null);
        ok(put("/billing-profiles/" + project), company);
    }

    private String partner(Map<String, Object> details) throws Exception {
        Map<String, Object> body = new HashMap<>(details);
        body.put("projectId", project);
        return ok(post("/partners"), body).path("partnerId").asText();
    }

    private int count(String table) {
        return jdbc.queryForObject("select count(*) from " + table + " where project_id = ?", Integer.class, project);
    }

    private String text(MockHttpServletRequestBuilder request) throws Exception {
        var response = mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        return response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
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
