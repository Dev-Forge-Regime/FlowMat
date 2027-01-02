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
 * Company expenses, monthly plans and the cash book (docs/architecture/adr/ADR-122-company-expenses.md): a planned month counts until
 * its expense is written and never beside it, closed months stay closed, and viewers see none of it.
 */
@AutoConfigureMockMvc
class CompanyExpenseIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    private String project;
    private LocalDate today;
    private YearMonth month;

    @Test
    void aPlannedMonthCountsUntilItsExpenseIsWritten() throws Exception {
        start();
        // Paid on today's day every month, this month and next: in 5 weeks both days fall, one each.
        JsonNode rent = ok(post("/expense-plans"), plan("Rent", "1000000", today.getDayOfMonth(), month, month.plusMonths(1)));
        assertThat(rent.path("waiting")).hasSize(1);
        assertThat(rent.path("waiting").get(0).path("dueOn").asText()).isEqualTo(today.toString());
        won(planned(6), "2000000");
        // Only what falls in the weeks is counted, and a plan goes into nothing else.
        won(planned(1), "1000000");
        won(ok(forecast(1), null).path("later").path("plannedOut"), "0");

        // The real one is another amount: the month is gone from the plans and is money that went out.
        Map<String, Object> paid = expense(today, "1050000");
        paid.put("expensePlanId", rent.path("expensePlanId").asText());
        paid.put("planMonth", month.toString());
        JsonNode written = ok(post("/company-expenses"), paid);
        assertThat(written.path("expenseNumber").asText()).isEqualTo("EX-0001");
        won(planned(6), "1000000");
        won(book().path("moneyOut"), "1050000");
        // The same request again writes nothing; another for the month is refused, and so is a month the plan does not have.
        assertThat(ok(post("/company-expenses"), paid).path("expenseId")).isEqualTo(written.path("expenseId"));
        paid.put("requestId", id());
        assertThat(call(DEMO_OWNER, post("/company-expenses"), paid, 409).path("message").asText()).contains("EX-0001");
        paid.put("planMonth", month.minusMonths(1).toString());
        call(DEMO_OWNER, post("/company-expenses"), paid, 400);

        // Cancelled, the month waits again and can be written again.
        ok(post("/company-expenses/" + written.path("expenseId").asText() + "/cancel"), Map.of("reason", "Wrong amount"));
        won(planned(6), "2000000");
        won(book().path("moneyOut"), "0");
        paid.put("planMonth", month.toString());
        assertThat(ok(post("/company-expenses"), paid).path("expenseNumber").asText()).isEqualTo("EX-0002");

        // Ended after this month, nothing more is expected.
        Map<String, Object> ended = plan("Rent", "1000000", today.getDayOfMonth(), month, month);
        ended.put("expectedVersion", 0);
        ok(put("/expense-plans/" + rent.path("expensePlanId").asText()), ended);
        call(DEMO_OWNER, put("/expense-plans/" + rent.path("expensePlanId").asText()), ended, 409);
        won(planned(6), "0");
    }

    @Test
    void aMonthNotWrittenIsPastDueAndAShortMonthPaysOnItsLastDay() throws Exception {
        start();
        // Last month's is late; older ones are not waited for. Day 31 is the month's last day.
        JsonNode late = ok(post("/expense-plans"), plan("Phone", "50000", 31, month.minusMonths(5), month.minusMonths(1)));
        assertThat(late.path("waiting")).hasSize(1);
        assertThat(late.path("waiting").get(0).path("dueOn").asText()).isEqualTo(month.minusMonths(1).atEndOfMonth().toString());
        assertThat(late.path("waiting").get(0).path("late").asBoolean()).isTrue();
        won(ok(forecast(4), null).path("overdue").path("plannedOut"), "50000");
        won(planned(4), "0");
    }

    @Test
    void closedMonthsStayClosed() throws Exception {
        start();
        LocalDate before = month.minusMonths(1).atDay(3);
        JsonNode written = ok(post("/company-expenses"), expense(before, "7000"));
        JsonNode preview = ok(get("/period-closes/preview").param("projectId", project).param("throughMonth", month.minusMonths(1).toString()), null);
        won(preview.path("companyExpenses").path("total"), "7000");
        ok(post("/period-closes"), Map.of("projectId", project, "throughMonth", month.minusMonths(1).toString(), "requestId", id()));
        call(DEMO_OWNER, post("/company-expenses"), expense(before, "1"), 409);
        call(DEMO_OWNER, post("/company-expenses/" + written.path("expenseId").asText() + "/cancel"), Map.of("reason", "Wrong"), 409);
        // Last month's bill written late, on an open day.
        JsonNode plan = ok(post("/expense-plans"), plan("Power", "30000", 20, month.minusMonths(1), null));
        Map<String, Object> late = expense(today, "31000");
        late.put("expensePlanId", plan.path("expensePlanId").asText());
        late.put("planMonth", month.minusMonths(1).toString());
        ok(post("/company-expenses"), late);
        won(ok(forecast(4), null).path("overdue").path("plannedOut"), today.getDayOfMonth() > 20 ? "30000" : "0");
    }

    @Test
    void theCashBookHasWhatMovedAndOnlyThat() throws Exception {
        start();
        String bakery = partner("Bakery", true);
        String mill = partner("Mill", false);
        JsonNode received = ok(post("/customer-payments"), money(bakery, "receivedOn", "9000", "bank_transfer"));
        ok(post("/supplier-payments"), money(mill, "paidOn", "4000", "cash"));
        JsonNode undone = ok(post("/supplier-payments"), money(mill, "paidOn", "800", "cash"));
        ok(post("/supplier-payments/" + undone.path("paymentId").asText() + "/cancel"), Map.of("reason", "Wrong"));
        ok(post("/customer-refunds"), Map.of("paymentId", received.path("paymentId").asText(), "refundedOn", today.toString(), "amount", 1000,
            "method", "bank_transfer", "reason", "Too much", "requestId", id()));
        ok(post("/company-expenses"), expense(today, "500"));
        JsonNode book = book();
        won(book.path("moneyIn"), "9000");
        won(book.path("moneyOut"), "5500");
        assertThat(book.path("entries").findValuesAsText("kind")).containsExactly("payment", "supplier_payment", "refund", "expense");
        JsonNode cash = book.path("methods").valueStream().filter(one -> "cash".equals(one.path("method").asText())).findFirst().orElseThrow();
        won(cash.path("moneyOut"), "4000");
    }

    @Test
    void viewersSeeNoneOfItAndBadOnesAreRefused() throws Exception {
        start();
        ok(post("/expense-plans"), plan("Salaries", "5000000", today.getDayOfMonth(), month, null));
        JsonNode written = ok(post("/company-expenses"), expense(today, "100"));
        String viewer = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", viewer, viewer + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)", id(), project, viewer,
            "viewer");
        String day = today.toString();
        call(viewer, get("/company-expenses").param("projectId", project).param("from", day).param("to", day), null, 403);
        call(viewer, get("/cash-book").param("projectId", project).param("from", day).param("to", day), null, 403);
        call(viewer, get("/expense-plans").param("projectId", project), null, 403);
        call(viewer, post("/company-expenses"), expense(today, "1"), 403);
        call(viewer, post("/company-expenses/" + written.path("expenseId").asText() + "/cancel"), Map.of("reason", "x"), 403);
        // The forecast is still theirs to read, and says that the plans are not in it.
        JsonNode theirs = call(viewer, forecast(4), null, 200).path("data");
        assertThat(theirs.path("plansLeftOut").asBoolean()).isTrue();
        assertThat(theirs.toString()).doesNotContain("5000000");
        assertThat(ok(forecast(4), null).path("plansLeftOut").asBoolean()).isFalse();
        JsonNode preview = call(viewer, get("/period-closes/preview").param("projectId", project)
            .param("throughMonth", month.minusMonths(1).toString()), null, 200).path("data");
        assertThat(preview.path("companyExpenses").isNull()).isTrue();

        for (Map<String, Object> wrong : List.<Map<String, Object>>of(Map.of("amount", "0.5"), Map.of("amount", 0), Map.of("category", "fun"),
            Map.of("method", "offset"), Map.of("spentOn", today.plusDays(1).toString()), Map.of("planMonth", month.toString()))) {
            Map<String, Object> body = expense(today, "10");
            body.putAll(wrong);
            call(DEMO_OWNER, post("/company-expenses"), body, 400);
        }
        Map<String, Object> backwards = plan("Rent", "1", 1, month, month.minusMonths(1));
        call(DEMO_OWNER, post("/expense-plans"), backwards, 400);
        backwards.put("lastMonth", "soon");
        call(DEMO_OWNER, post("/expense-plans"), backwards, 400);
        call(DEMO_OWNER, post("/expense-plans"), plan("Rent", "1", 32, month, null), 400);
    }

    private void start() throws Exception {
        String tag = id().substring(0, 8);
        project = ok(post("/projects"), Map.of("projectName", "Expenses " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        today = calendar.today(project);
        month = YearMonth.from(today);
    }

    private String partner(String name, boolean customer) throws Exception {
        return ok(post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", customer, "supplier", !customer))
            .path("partnerId").asText();
    }

    private Map<String, Object> money(String partner, String dayField, String amount, String method) {
        return Map.of("projectId", project, "partnerId", partner, dayField, today.toString(), "amount", new BigDecimal(amount), "method", method,
            "requestId", id());
    }

    private Map<String, Object> expense(LocalDate day, String amount) {
        return new HashMap<>(Map.of("projectId", project, "spentOn", day.toString(), "category", "other", "amount", new BigDecimal(amount),
            "method", "bank_transfer", "requestId", id()));
    }

    private Map<String, Object> plan(String name, String amount, int day, YearMonth first, YearMonth last) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "planName", name, "category", "rent", "amount",
            new BigDecimal(amount), "dayOfMonth", day, "method", "bank_transfer", "firstMonth", first.toString()));
        body.put("lastMonth", last == null ? null : last.toString());
        return body;
    }

    private MockHttpServletRequestBuilder forecast(int weeks) {
        return get("/cash-forecast").param("projectId", project).param("weeks", String.valueOf(weeks));
    }

    private JsonNode planned(int weeks) throws Exception {
        BigDecimal sum = ok(forecast(weeks), null).path("weeks").valueStream().map(one -> one.path("flow").path("plannedOut").decimalValue())
            .reduce(BigDecimal.ZERO, BigDecimal::add);
        return mapper.getNodeFactory().numberNode(sum);
    }

    private JsonNode book() throws Exception {
        return ok(get("/cash-book").param("projectId", project).param("from", month.atDay(1).toString()).param("to", today.toString()), null);
    }

    private static void won(JsonNode actual, String expected) {
        assertThat(actual.decimalValue()).isEqualByComparingTo(expected);
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return call(DEMO_OWNER, request, body, 200).path("data");
    }

    private JsonNode call(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return mapper.readTree(response.getContentAsString());
    }
}
