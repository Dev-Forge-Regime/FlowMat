package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.stream.StreamSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Sales orders and invoices a page at a time and the sums over all of them (ADR-103), against what the whole lists say, in a
 * project of its own.
 */
@AutoConfigureMockMvc
class SalesAndInvoiceSearchIntegrationTest extends IntegrationTestSupport {

    private static final int DOCUMENTS = 230;

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;

    /**
     * Documents 1 to 230, ten to an instant, for three partners in turn. Orders: every 7th cancelled, every 5th a quote, the others
     * confirmed with two lines; of those every 2nd shipped in full, every 3rd in part, and some of it back to be sent again.
     * Invoices: every 11th cancelled, every 2nd paid, every 3rd paid in part, some with credit notes and write-offs.
     */
    @BeforeEach
    void documents() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        jdbc.update("insert into project(project_id, project_name, owner_id) values (?, ?, ?)", project, project, DEMO_OWNER);
        jdbc.update("insert into item(item_id, project_id, item_code, item_name, unit_id) values (?, ?, 'BREAD', 'Bread 100%', 'unit_kg')",
            project + "-item", project);
        jdbc.update("insert into inventory(inventory_id, project_id, item_id, quantity, reserved_quantity, available_quantity) values (?, ?, ?, 0, 0, 0)",
            project + "-stock", project, project + "-item");
        run("""
            insert into sales_order(sales_order_id, project_id, order_number, status, partner_id, partner_name, customer_reference, order_date, created_by,
                created_at, confirmed_by, confirmed_at, cancelled_at, cancel_reason)
            select '{p}-so' || g, '{p}', 'SO-' || lpad(g::text, 4, '0'),
                case when g % 7 = 0 then 'cancelled' when g % 5 = 0 then 'quote' else 'confirmed' end, '{p}-c' || g % 3, 'Customer_' || g % 3,
                'REF-' || g, current_date, 'x', {at}, 'x', now(), case when g % 7 = 0 then now() end, case when g % 7 = 0 then 'x' end
            from generate_series(1, 230) g
            """);
        run("""
            insert into sales_order_line(line_id, sales_order_id, line_no, item_id, item_code, item_name, quantity, unit_price)
            select '{p}-sol' || g || '-' || n, '{p}-so' || g, n, '{p}-item', case when n = 1 then 'BREAD' else 'CAKE-' || g end, 'Bread 100%', 10 + n, 1.2345 * n
            from generate_series(1, 230) g, generate_series(1, 2) n
            """);
        run("""
            insert into sales_shipment(shipment_id, project_id, sales_order_id, shipment_number, status, shipped_on, request_id, created_by, created_at,
                cancelled_at, cancel_reason)
            select '{p}-sh' || g || k, '{p}', '{p}-so' || g, 'SH-' || g || k, case when k = 'x' then 'cancelled' else 'shipped' end, current_date, g || k, 'x', now(),
                case when k = 'x' then now() end, case when k = 'x' then 'x' end
            from generate_series(1, 230) g, unnest(array['a', 'x']) k where g % 2 = 0 or g % 3 = 0
            """);
        run("""
            insert into sales_shipment_line(line_id, shipment_id, line_no, order_line_id, item_id, item_code, item_name, inventory_id, quantity, unit_price)
            select '{p}-shl' || g || k || n, '{p}-sh' || g || k, n, '{p}-sol' || g || '-' || n, '{p}-item', 'BREAD', 'Bread', '{p}-stock',
                case when g % 2 = 0 then 10 + n else 4 end, 1
            from generate_series(1, 230) g, unnest(array['a', 'x']) k, generate_series(1, 2) n where g % 2 = 0 or g % 3 = 0
            """);
        run("""
            insert into sales_return(return_id, project_id, sales_order_id, shipment_id, shipment_line_id, order_line_id, return_number, status, item_id,
                inventory_id, quantity, replace_yn, returned_on, reason, request_id, created_by, created_at)
            select '{p}-rt' || g, '{p}', '{p}-so' || g, '{p}-sh' || g || 'a', '{p}-shl' || g || 'a1', '{p}-sol' || g || '-1', 'RT-' || g, 'returned', '{p}-item',
                '{p}-stock', 2, case when g % 4 = 0 then 'Y' else 'N' end, current_date, 'x', g::text, 'x', now()
            from generate_series(2, 60, 2) g
            """);
        run("""
            insert into sales_invoice(invoice_id, project_id, invoice_number, status, tax_type, issue_date, due_date, partner_id, partner_name, company_name,
                company_business_number, supply_amount, tax_amount, total_amount, request_id, created_by, created_at, cancelled_at, cancel_reason)
            select '{p}-si' || g, '{p}', 'INV-' || lpad(g::text, 4, '0'), case when g % 11 = 0 then 'cancelled' else 'issued' end, 'taxable',
                date '2026-03-01' + g, date '2026-04-01' + g, '{p}-c' || g % 3, 'Customer_' || g % 3, 'Us', '1234567890', 1000 + g, 100, 1100 + g, g::text, 'x',
                {at}, case when g % 11 = 0 then now() end, case when g % 11 = 0 then 'x' end
            from generate_series(1, 230) g
            """);
        run("""
            insert into sales_invoice_line(line_id, invoice_id, line_no, shipment_id, shipment_number, shipment_line_id, item_id, item_code, item_name, quantity,
                unit_price, supply_amount)
            select '{p}-sil' || g, '{p}-si' || g, 1, 's', 'SH-' || g, 'l', 'i', 'BREAD', 'Bread 100%', 1, 1000 + g, 1000 + g from generate_series(1, 230) g
            """);
        run("""
            insert into customer_payment(payment_id, project_id, payment_number, status, partner_id, partner_name, received_on, amount, method, request_id,
                created_by, created_at) values ('{p}-cp', '{p}', 'RCV-0001', 'recorded', '{p}-c0', 'Customer_0', current_date, 9999999, 'cash', '1', 'x', now())
            """);
        run("""
            insert into payment_allocation(allocation_id, project_id, payment_id, invoice_id, amount, request_id, created_by, created_at, released_at)
            select '{p}-pa' || g || k, '{p}', '{p}-cp', '{p}-si' || g, case when g % 2 = 0 then 1100 + g else 500 end, g || k, 'x', now(),
                case when k = 'released' then now() end
            from generate_series(1, 230) g, unnest(array['live', 'released']) k where (g % 2 = 0 or g % 3 = 0) and (k = 'live' or g % 5 = 0)
            """);
        run("""
            insert into sales_credit_note(credit_note_id, project_id, invoice_id, credit_number, status, issue_date, partner_id, partner_name, supply_amount,
                tax_amount, total_amount, reason, request_id, created_by, created_at, cancelled_at, cancel_reason)
            select '{p}-cn' || g || k, '{p}', '{p}-si' || g, 'CN-' || g || k, k, current_date, 'c', 'c', 600 + g, 0, 600 + g, 'x', g || k, 'x', now(),
                case when k = 'cancelled' then now() end, case when k = 'cancelled' then 'x' end
            from generate_series(3, 230, 6) g, unnest(array['issued', 'cancelled']) k
            """);
        run("""
            insert into sales_write_off(write_off_id, project_id, invoice_id, write_off_number, status, written_off_on, partner_id, partner_name, amount, reason,
                request_id, created_by, created_at)
            select '{p}-wo' || g, '{p}', '{p}-si' || g, 'WO-' || g, 'issued', current_date, 'c', 'c', 1100 + g, 'x', g::text, 'x', now()
            from generate_series(1, 230, 30) g
            """);
        run("""
            insert into purchase_invoice(invoice_id, project_id, invoice_number, status, tax_type, issue_date, due_date, partner_id, partner_name,
                supplier_invoice_number, supply_amount, tax_amount, total_amount, request_id, created_by, created_at, cancelled_at, cancel_reason)
            select '{p}-pi' || g, '{p}', 'PIN-' || lpad(g::text, 4, '0'), case when g % 11 = 0 then 'cancelled' else 'recorded' end, 'taxable',
                date '2026-03-01' + g, date '2026-04-01' + g, '{p}-s' || g % 3, 'Supplier ' || g % 3, 'THEIRS-' || g, 2000 + g, 200, 2200 + g, g::text, 'x',
                {at}, case when g % 11 = 0 then now() end, case when g % 11 = 0 then 'x' end
            from generate_series(1, 230) g
            """);
        run("""
            insert into purchase_invoice_line(line_id, invoice_id, line_no, receipt_id, purchase_order_id, order_number, item_id, item_code, item_name, quantity,
                unit_price, supply_amount)
            select '{p}-pil' || g, '{p}-pi' || g, 1, 'r', 'o', 'PO-' || g, 'i', 'FLOUR', 'Flour', 1, 2000 + g, 2000 + g from generate_series(1, 230) g
            """);
        run("""
            insert into supplier_payment(payment_id, project_id, payment_number, status, partner_id, partner_name, paid_on, amount, method, request_id, created_by,
                created_at) values ('{p}-sp', '{p}', 'PAY-0001', 'recorded', '{p}-s0', 'Supplier 0', current_date, 9999999, 'cash', '1', 'x', now())
            """);
        run("""
            insert into supplier_payment_allocation(allocation_id, project_id, payment_id, invoice_id, amount, request_id, created_by, created_at, released_at)
            select '{p}-spa' || g, '{p}', '{p}-sp', '{p}-pi' || g, 2200 + g, g::text, 'x', now(), case when g % 4 = 0 then now() end
            from generate_series(2, 230, 2) g
            """);
    }

    @Test
    void pagesGiveEveryDocumentOnceNewestFirst() throws Exception {
        for (String path : List.of("/sales-orders", "/sales-invoices", "/purchase-invoices")) {
            String id = path.equals("/sales-orders") ? "salesOrderId" : "invoiceId";
            List<JsonNode> whole = rows(path);
            assertThat(whole).as(path).hasSize(DOCUMENTS);
            List<JsonNode> expected = whole.stream().sorted(Comparator.comparing((JsonNode one) -> java.time.OffsetDateTime.parse(one.path("createdAt").asText()))
                .thenComparing(one -> one.path(id).asText()).reversed()).toList();
            assertThat(walk(path, "limit", "7")).as(path).containsExactlyElementsOf(expected);
            JsonNode first = data(path + "/search");
            assertThat(first.path("items")).hasSize(100);
            assertThat(first.path("nextCursor").asText()).isNotBlank();
        }
    }

    @Test
    void theDatabaseFiltersAndSearches() throws Exception {
        assertThat(walk("/sales-orders", "status", "confirmed", "limit", "9")).containsExactlyInAnyOrderElementsOf(rows("/sales-orders", "status", "confirmed"));
        assertThat(numbers("/sales-orders", "orderNumber", "q", "so-0007")).containsExactly("SO-0007");
        assertThat(numbers("/sales-orders", "orderNumber", "q", "ref-230")).containsExactly("SO-0230");
        assertThat(numbers("/sales-orders", "orderNumber", "q", "cake-12")).hasSize(11).contains("SO-0012", "SO-0120");
        assertThat(walk("/sales-orders", "q", "omer_1")).hasSize(77);
        assertThat(walk("/sales-orders", "q", "omer%1")).isEmpty();

        String customer = project + "-c1";
        assertThat(walk("/sales-invoices", "partnerId", customer, "status", "issued")).containsExactlyInAnyOrderElementsOf(
            rows("/sales-invoices", "partnerId", customer, "status", "issued"));
        assertThat(numbers("/sales-invoices", "invoiceNumber", "q", "sh-229")).containsExactly("INV-0229");
        assertThat(walk("/sales-invoices", "q", "bread 100%")).hasSize(DOCUMENTS);
        assertThat(numbers("/purchase-invoices", "invoiceNumber", "q", "theirs-229")).containsExactly("PIN-0229");
        assertThat(numbers("/purchase-invoices", "invoiceNumber", "q", "po-229")).containsExactly("PIN-0229");
        assertThat(walk("/purchase-invoices", "status", "cancelled")).hasSize(20);
    }

    @Test
    void whatIsLeftToShipIsWhatTheOrdersSay() throws Exception {
        int count = 0;
        BigDecimal value = BigDecimal.ZERO;
        for (JsonNode order : rows("/sales-orders")) {
            if (!order.path("status").asText().equals("confirmed") || order.path("shipping").asText().equals("full")) {
                continue;
            }
            count++;
            for (JsonNode line : order.path("lines")) {
                value = value.add(line.path("quantity").decimalValue().subtract(line.path("shippedQuantity").decimalValue()).max(BigDecimal.ZERO)
                    .multiply(line.path("unitPrice").decimalValue()));
            }
        }
        JsonNode left = data("/sales-orders/to-ship");
        assertThat(count).isBetween(50, 200);
        assertThat(left.path("count").asInt()).isEqualTo(count);
        assertThat(left.path("value").decimalValue()).isEqualByComparingTo(value.setScale(4, java.math.RoundingMode.HALF_UP));
    }

    @Test
    void openInvoicesAreThoseWithABalance() throws Exception {
        for (String path : List.of("/sales-invoices", "/purchase-invoices")) {
            Predicate<JsonNode> open = one -> !one.path("status").asText().equals("cancelled") && one.path("balance").decimalValue().signum() > 0;
            List<JsonNode> expected = rows(path).stream().filter(open).toList();
            assertThat(expected).hasSizeBetween(20, 200);
            assertThat(rows(path + "/open")).as(path).containsExactlyInAnyOrderElementsOf(expected);
            String partner = expected.get(0).path("partnerId").asText();
            assertThat(rows(path + "/open", "partnerId", partner)).as(path)
                .containsExactlyInAnyOrderElementsOf(expected.stream().filter(one -> one.path("partnerId").asText().equals(partner)).toList());
        }
    }

    @Test
    void supplyTotalsAreWhatTheInvoicesAddUpTo() throws Exception {
        for (String path : List.of("/sales-invoices", "/purchase-invoices")) {
            String partner = rows(path).get(0).path("partnerId").asText();
            for (String only : new String[] {null, partner}) {
                Map<String, BigDecimal> months = new TreeMap<>();
                rows(path).stream().filter(one -> !one.path("status").asText().equals("cancelled"))
                    .filter(one -> only == null || only.equals(one.path("partnerId").asText()))
                    .filter(one -> one.path("issueDate").asText().compareTo("2026-04-15") >= 0 && one.path("issueDate").asText().compareTo("2026-08-10") <= 0)
                    .forEach(one -> months.merge(one.path("issueDate").asText().substring(0, 7), one.path("supplyAmount").decimalValue(), BigDecimal::add));
                JsonNode totals = only == null ? data(path + "/supply-totals", "from", "2026-04-15", "to", "2026-08-10")
                    : data(path + "/supply-totals", "from", "2026-04-15", "to", "2026-08-10", "partnerId", only);
                Map<String, BigDecimal> answered = new TreeMap<>();
                totals.path("months").forEach(one -> answered.put(one.path("month").asText(), one.path("supplyAmount").decimalValue()));
                assertThat(answered).hasSize(5).usingRecursiveComparison().withComparatorForType(BigDecimal::compareTo, BigDecimal.class).isEqualTo(months);
                assertThat(totals.path("supplyAmount").decimalValue()).isEqualByComparingTo(months.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add));
            }
            assertThat(data(path + "/supply-totals", "from", "2020-01-01", "to", "2020-01-31").path("supplyAmount").decimalValue()).isZero();
        }
    }

    @Test
    void partnersAreNamedOnceByTheirNewestInvoice() throws Exception {
        jdbc.update("update sales_invoice set partner_name = 'Renamed' where invoice_id = ?", project + "-si230");
        List<JsonNode> partners = rows("/sales-invoices/partners");
        assertThat(partners).extracting(one -> one.path("partnerId").asText()).containsExactlyInAnyOrder(project + "-c0", project + "-c1", project + "-c2");
        assertThat(partners).extracting(one -> one.path("partnerName").asText()).contains("Renamed").doesNotContain("Customer_" + 230 % 3);
        assertThat(rows("/purchase-invoices/partners")).hasSize(3);
    }

    @Test
    void badRequestsAndOutsidersAreRefused() throws Exception {
        for (String path : List.of("/sales-orders/search", "/sales-invoices/search", "/purchase-invoices/search")) {
            for (String[] bad : new String[][] {{"limit", "0"}, {"cursor", "nonsense"}, {"status", "lost"}, {"q", "a\0b"}}) {
                assertThat(status(request(path, bad), DEMO_OWNER)).as(path + " " + bad[0]).isEqualTo(400);
            }
        }
        for (String[] bad : new String[][] {{}, {"from", "2026-01-02", "to", "2026-01-01"}, {"from", "2000-01-01", "to", "2026-01-01"},
            {"from", "+999999999-12-31", "to", "+999999999-12-31"}, {"from", "+300000-01-01", "to", "+300000-01-02"},
            {"from", "-300000-01-01", "to", "-300000-01-02"}}) {
            assertThat(status(request("/sales-invoices/supply-totals", bad), DEMO_OWNER)).as(String.join(" ", bad)).isEqualTo(400);
        }
        for (String path : List.of("/sales-orders/search", "/sales-orders/to-ship", "/sales-invoices/search", "/sales-invoices/open", "/sales-invoices/supply-totals",
            "/sales-invoices/partners", "/purchase-invoices/search", "/purchase-invoices/open", "/purchase-invoices/supply-totals", "/purchase-invoices/partners")) {
            assertThat(status(request(path, "from", "2026-01-01", "to", "2026-01-02"), "outsider")).as(path).isEqualTo(403);
        }
    }

    private void run(String sql) {
        jdbc.execute(sql.replace("{p}", project).replace("{at}", "timestamptz '2026-01-01 00:00Z' + (g / 10) * interval '1 hour'"));
    }

    private List<String> numbers(String path, String field, String... params) throws Exception {
        return walk(path, params).stream().map(one -> one.path(field).asText()).toList();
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
            assertThat(found).hasSizeLessThanOrEqualTo(DOCUMENTS);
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
