package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Customer and supplier payments a page at a time, and those with money left (ADR-103), against what the whole lists say. */
@AutoConfigureMockMvc
class PaymentSearchIntegrationTest extends IntegrationTestSupport {

    private static final int PAYMENTS = 230;
    private static final List<String> PATHS = List.of("/customer-payments", "/supplier-payments");

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;

    /**
     * Payments 1 to 230 of 1,000, ten to an instant, from three partners in turn; every 7th cancelled. Every 2nd is on an invoice in
     * full, every 3rd in part, and every 5th was taken back off. Of the customers' every 3rd has the rest refunded, or a cancelled refund.
     */
    @BeforeEach
    void payments() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        jdbc.update("insert into project(project_id, project_name, owner_id) values (?, ?, ?)", project, project, DEMO_OWNER);
        run("""
            insert into sales_invoice(invoice_id, project_id, invoice_number, status, tax_type, issue_date, due_date, partner_id, partner_name, company_name,
                company_business_number, supply_amount, tax_amount, total_amount, request_id, created_by, created_at)
            values ('{p}-si', '{p}', 'INV-0001', 'issued', 'taxable', '2026-03-01', '2026-04-01', '{p}-c0', 'Partner_0', 'Us', '1234567890', 900000, 90000, 990000,
                '1', 'x', now())
            """);
        run("""
            insert into purchase_invoice(invoice_id, project_id, invoice_number, status, tax_type, issue_date, due_date, partner_id, partner_name,
                supply_amount, tax_amount, total_amount, request_id, created_by, created_at)
            values ('{p}-pi', '{p}', 'PIN-0001', 'recorded', 'taxable', '2026-03-01', '2026-04-01', '{p}-c0', 'Partner_0', 900000, 90000, 990000, '1', 'x', now())
            """);
        for (String[] side : new String[][] {{"customer_payment", "received_on", "RCV", "payment_allocation", "si"},
            {"supplier_payment", "paid_on", "PAY", "supplier_payment_allocation", "pi"}}) {
            run("""
                insert into %s(payment_id, project_id, payment_number, status, partner_id, partner_name, %s, amount, method, reference, request_id, created_by,
                    created_at, cancelled_at, cancel_reason)
                select '{p}-p' || g, '{p}', '%s-' || lpad(g::text, 4, '0'), case when g %% 7 = 0 then 'cancelled' else 'recorded' end, '{p}-c' || g %% 3,
                    'Partner_' || g %% 3, current_date, 1000, 'cash', case when g %% 10 = 0 then 'BANK 100%%-' || g end, g::text, 'x', {at},
                    case when g %% 7 = 0 then now() end, case when g %% 7 = 0 then 'x' end
                from generate_series(1, 230) g
                """.formatted(side[0], side[1], side[2]));
            run("""
                insert into %s(allocation_id, project_id, payment_id, invoice_id, amount, request_id, created_by, created_at, released_at)
                select '{p}-a' || g, '{p}', '{p}-p' || g, '{p}-%s', case when g %% 2 = 0 then 1000 else 400 end, g::text, 'x', now(),
                    case when g %% 5 = 0 or g %% 7 = 0 then now() end
                from generate_series(1, 230) g where g %% 2 = 0 or g %% 3 = 0
                """.formatted(side[3], side[4]));
        }
        run("""
            insert into customer_refund(refund_id, project_id, payment_id, refund_number, status, refunded_on, partner_id, partner_name, amount, method, reason,
                request_id, created_by, created_at, cancelled_at, cancel_reason)
            select '{p}-r' || g, '{p}', '{p}-p' || g, 'RF-' || g, case when g % 9 = 0 then 'cancelled' else 'issued' end, current_date, 'c', 'c', 600, 'cash', 'x',
                g::text, 'x', now(), case when g % 9 = 0 then now() end, case when g % 9 = 0 then 'x' end
            from generate_series(3, 230, 6) g where g % 7 <> 0
            """);
    }

    @Test
    void pagesGiveEveryPaymentOnceNewestFirst() throws Exception {
        for (String path : PATHS) {
            List<JsonNode> whole = rows(path);
            assertThat(whole).as(path).hasSize(PAYMENTS);
            List<JsonNode> expected = whole.stream().sorted(Comparator.comparing((JsonNode one) -> OffsetDateTime.parse(one.path("createdAt").asText()))
                .thenComparing(one -> one.path("paymentId").asText()).reversed()).toList();
            assertThat(walk(path, "limit", "7")).as(path).containsExactlyElementsOf(expected);
            JsonNode first = data(path + "/search");
            assertThat(first.path("items")).hasSize(100);
            assertThat(first.path("nextCursor").asText()).isNotBlank();
        }
    }

    @Test
    void theDatabaseFiltersAndSearches() throws Exception {
        for (String path : PATHS) {
            String partner = project + "-c1";
            assertThat(walk(path, "partnerId", partner, "status", "recorded", "limit", "9")).as(path).hasSizeGreaterThan(50).containsExactlyInAnyOrderElementsOf(
                rows(path, "partnerId", partner).stream().filter(one -> one.path("status").asText().equals("recorded")).toList());
            assertThat(walk(path, "status", "cancelled")).as(path).hasSize(32);
            assertThat(walk(path, "q", "-0229")).as(path).extracting(one -> one.path("paymentId").asText()).containsExactly(project + "-p229");
            assertThat(walk(path, "q", "bank 100%-", "limit", "5")).as(path).hasSize(23);
            assertThat(walk(path, "q", "tner_2")).as(path).hasSize(77);
            assertThat(walk(path, "q", "tner%2")).as(path).isEmpty();
        }
    }

    @Test
    void openPaymentsAreThoseWithMoneyLeft() throws Exception {
        for (String path : PATHS) {
            List<JsonNode> left = rows(path).stream().filter(one -> one.path("unapplied").decimalValue().signum() > 0).toList();
            assertThat(left).as(path).hasSizeBetween(50, 200);
            assertThat(walk(path, "open", "true", "limit", "9")).as(path).containsExactlyInAnyOrderElementsOf(left);
            assertThat(walk(path, "open", "true", "status", "cancelled")).as(path).isEmpty();
            if (path.startsWith("/customer")) {
                assertThat(rows(path + "/open")).containsExactlyElementsOf(walk(path, "open", "true"));
            }
        }
        // A refund of what was left closes a payment, a cancelled one does not.
        assertThat(rows("/customer-payments/open")).extracting(one -> one.path("paymentId").asText()).contains(project + "-p9").doesNotContain(project + "-p3");
    }

    @Test
    void refundsPageAndAreFound() throws Exception {
        jdbc.update("delete from customer_refund where project_id = ?", project);
        for (String[] side : new String[][] {{"/customer-refunds", "customer_refund", "issued", "RCV"}, {"/supplier-refunds", "supplier_refund", "recorded", "PAY"}}) {
            run("""
                insert into %s(refund_id, project_id, payment_id, refund_number, status, refunded_on, partner_id, partner_name, amount, method, reason,
                    request_id, created_by, created_at, cancelled_at, cancel_reason)
                select '{p}-b' || lpad(g::text, 3, '0'), '{p}', '{p}-p' || g, 'REF-' || lpad(g::text, 4, '0'), case when g %% 9 = 0 then 'cancelled' else '%s' end,
                    current_date, '{p}-c' || g %% 3, 'Partner_' || g %% 3, 100, 'cash', case when g %% 10 = 0 then 'Paid 100%% twice' else 'Overpaid' end, g::text, 'x',
                    {at}, case when g %% 9 = 0 then now() end, case when g %% 9 = 0 then 'x' end
                from generate_series(1, 230) g
                """.formatted(side[1], side[2]));
            String path = side[0];
            List<JsonNode> whole = rows(path);
            assertThat(whole).as(path).hasSize(230);
            assertThat(walk(path, "limit", "7")).as(path).containsExactlyElementsOf(whole);
            assertThat(walk(path, "q", "ref-0021")).as(path).extracting(one -> one.path("paymentNumber").asText()).containsExactly(side[3] + "-0021");
            assertThat(walk(path, "q", side[3].toLowerCase() + "-0021")).as(path).extracting(one -> one.path("refundNumber").asText()).containsExactly("REF-0021");
            assertThat(walk(path, "q", "100% TW", "limit", "5")).as(path).hasSize(23);
            assertThat(walk(path, "q", "tner_2")).as(path).hasSize(77);
            assertThat(walk(path, "q", "tner%2")).as(path).isEmpty();
            assertThat(status(request(path + "/search"), "outsider")).as(path).isEqualTo(403);
            for (String[] bad : new String[][] {{"limit", "0"}, {"cursor", "nonsense"}, {"q", "a\0b"}}) {
                assertThat(status(request(path + "/search", bad), DEMO_OWNER)).as(path + " " + bad[0]).isEqualTo(400);
            }
        }
    }

    @Test
    void badRequestsAndOutsidersAreRefused() throws Exception {
        for (String path : List.of("/customer-payments/search", "/supplier-payments/search", "/customer-payments/open")) {
            assertThat(status(request(path), "outsider")).as(path).isEqualTo(403);
            assertThat(status(get(path), DEMO_OWNER)).as(path).isEqualTo(400);
            if (path.endsWith("/search")) {
                for (String[] bad : new String[][] {{"limit", "0"}, {"cursor", "nonsense"}, {"status", "lost"}, {"open", "maybe"}, {"q", "a\0b"}, {"partnerId", "a\0b"}}) {
                    assertThat(status(request(path, bad), DEMO_OWNER)).as(path + " " + bad[0]).isEqualTo(400);
                }
            }
        }
    }

    private void run(String sql) {
        jdbc.execute(sql.replace("{p}", project).replace("{at}", "timestamptz '2026-01-01 00:00Z' + (g / 10) * interval '1 hour'"));
    }

    /** Every row of the search from the first page to the last. */
    private List<JsonNode> walk(String path, String... params) throws Exception {
        List<JsonNode> found = new ArrayList<>();
        String cursor = null;
        do {
            List<String> asked = new ArrayList<>(List.of(params));
            if (cursor != null) {
                asked.addAll(List.of("cursor", cursor));
            }
            JsonNode page = data(path + "/search", asked.toArray(String[]::new));
            page.path("items").forEach(found::add);
            cursor = page.path("nextCursor").isNull() ? null : page.path("nextCursor").asText();
            assertThat(found).hasSizeLessThanOrEqualTo(PAYMENTS);
        } while (cursor != null);
        return found;
    }

    private List<JsonNode> rows(String path, String... params) throws Exception {
        return StreamSupport.stream(data(path, params).spliterator(), false).toList();
    }

    private JsonNode data(String path, String... params) throws Exception {
        var response = mvc.perform(request(path, params).header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertThat(response.getStatus()).as(path + " " + response.getContentAsString()).isEqualTo(200);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8)).path("data");
    }

    private int status(MockHttpServletRequestBuilder request, String user) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(user))).andReturn().getResponse().getStatus();
    }

    private MockHttpServletRequestBuilder request(String path, String... params) {
        MockHttpServletRequestBuilder request = get(path).param("projectId", project);
        for (int i = 0; i < params.length; i += 2) {
            request.param(params[i], params[i + 1]);
        }
        return request;
    }
}
