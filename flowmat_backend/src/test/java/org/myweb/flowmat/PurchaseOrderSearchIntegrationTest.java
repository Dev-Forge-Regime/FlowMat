package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Purchase orders a page at a time and the sums over all of them (ADR-103), against real Postgres, in a project of its own. */
@AutoConfigureMockMvc
class PurchaseOrderSearchIntegrationTest extends IntegrationTestSupport {

    private static final int ORDERS = 230;

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;
    private String flour;
    private String salt;

    /**
     * Orders 1 to 230, ten to an instant, by "Mill Co" (even) and "Salt_Works" (odd): the last 20 ordered, the others received as
     * LOT-n, flour (1 won) on even ones and salt (2 won) on odd ones. Order 7 went back in part for an NCR.
     */
    @BeforeEach
    void orders() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        flour = project + "-flour";
        salt = project + "-salt";
        jdbc.update("insert into project(project_id, project_name, owner_id, time_zone) values (?, ?, ?, 'Asia/Seoul')", project, project, DEMO_OWNER);
        for (String item : List.of(flour, salt)) {
            jdbc.update("insert into item(item_id, project_id, item_code, item_name, unit_id) values (?, ?, ?, ?, 'unit_kg')", item, project,
                item.equals(flour) ? "FLOUR" : "SALT", item.equals(flour) ? "Bread flour 100%" : "Sea salt");
        }
        jdbc.update("""
            insert into purchase_order(purchase_order_id, project_id, order_number, supplier_name, status, expected_date, created_by, created_at,
                ordered_by, ordered_at)
            select ? || '-' || g, ?, 'PO-' || lpad(g::text, 4, '0'), case when g % 2 = 0 then 'Mill Co' else 'Salt_Works' end,
                case when g > 210 then 'ordered' else 'received' end, current_date + 5, ?, timestamptz '2026-01-01 00:00Z' + (g / 10) * interval '1 hour',
                ?, now() - interval '1 day' from generate_series(1, ?) g
            """, project, project, DEMO_OWNER, DEMO_OWNER, ORDERS);
        jdbc.update("""
            insert into purchase_order_line(line_id, purchase_order_id, line_no, item_id, quantity, received_quantity, unit_price)
            select ? || '-l' || g, ? || '-' || g, 1, case when g % 2 = 0 then ? else ? end, 10, case when g > 210 then 0 else 10 end, 1 + g % 2
            from generate_series(1, ?) g
            """, project, project, flour, salt, ORDERS);
        jdbc.update("""
            insert into inventory(inventory_id, project_id, item_id, quantity, reserved_quantity, available_quantity)
            values (?, ?, ?, 0, 0, 0)
            """, project + "-stock", project, flour);
        jdbc.update("""
            insert into purchase_receipt(receipt_id, purchase_order_id, line_id, request_id, quantity, inventory_id, lot_no, received_by, received_at)
            select ? || '-r' || g, ? || '-' || g, ? || '-l' || g, gen_random_uuid(), 10, ?, 'Lot-' || g, ?, now() from generate_series(1, 210) g
            """, project, project, project, project + "-stock", DEMO_OWNER);
        jdbc.update("""
            insert into nonconformity(nonconformity_id, project_id, ncr_no, title, severity, raised_by, raised_at)
            values (?, ?, 'NCR-0001', 'Wet', 'minor', ?, now())
            """, project + "-ncr", project, DEMO_OWNER);
        jdbc.update("""
            insert into purchase_return(return_id, purchase_order_id, line_id, request_id, quantity, inventory_id, reason, returned_by, returned_at,
                nonconformity_id, ncr_no)
            values (?, ?, ?, gen_random_uuid(), 3, ?, 'Wet', ?, now(), ?, 'NCR-0001')
            """, project + "-back", project + "-7", project + "-l7", project + "-stock", DEMO_OWNER, project + "-ncr");
    }

    @Test
    void pagesGiveTheSameOrdersInTheSameOrderAsTheWholeList() throws Exception {
        JsonNode whole = data(get("/purchase-orders").param("projectId", project));
        assertThat(whole).hasSize(ORDERS);

        List<JsonNode> paged = walk("limit", "7");
        assertThat(paged).containsExactlyElementsOf(whole);

        JsonNode first = search();
        assertThat(first.path("items")).hasSize(100);
        assertThat(first.path("nextCursor").asText()).isNotBlank();
        assertThat(search("limit", "230").path("nextCursor").isNull()).isTrue();
    }

    @Test
    void anOrderAddedBetweenPagesNeitherRepeatsNorHidesOthers() throws Exception {
        JsonNode first = search("limit", "50");
        jdbc.update("""
            insert into purchase_order(purchase_order_id, project_id, order_number, supplier_name, status, created_by, created_at)
            values (?, ?, 'PO-0231', 'Mill Co', 'draft', ?, now())
            """, project + "-new", project, DEMO_OWNER);
        List<String> rest = walk("limit", "50", "cursor", first.path("nextCursor").asText()).stream()
            .map(one -> one.path("purchaseOrderId").asText()).toList();
        List<String> seen = new ArrayList<>();
        first.path("items").forEach(one -> seen.add(one.path("purchaseOrderId").asText()));
        seen.addAll(rest);
        assertThat(seen).hasSize(ORDERS).doesNotHaveDuplicates().doesNotContain(project + "-new");
    }

    @Test
    void theDatabaseFiltersWhatIsAskedFor() throws Exception {
        List<JsonNode> open = walk("status", "ordered", "limit", "9");
        assertThat(open).hasSize(20);
        assertThat(open).containsExactlyElementsOf(data(get("/purchase-orders").param("projectId", project).param("status", "ordered")));

        assertThat(numbers("q", "po-0007")).containsExactly("PO-0007");
        assertThat(walk("q", " mill ")).hasSize(115);
        assertThat(walk("q", "sea SALT")).hasSize(115);
        assertThat(walk("q", "sal", "status", "ordered")).hasSize(10);
        // % and _ are themselves.
        assertThat(walk("q", "100%")).hasSize(115);
        assertThat(walk("q", "salt_")).hasSize(115);
        assertThat(walk("q", "PO_00")).isEmpty();

        assertThat(numbers("lotNo", " LOT-8 ")).containsExactly("PO-0008");
        assertThat(numbers("lotNo", "lot-8", "itemId", flour)).containsExactly("PO-0008");
        assertThat(numbers("lotNo", "lot-8", "itemId", salt)).isEmpty();
        assertThat(walk("itemId", salt)).hasSize(115);
        assertThat(numbers("nonconformityId", project + "-ncr")).containsExactly("PO-0007");
        assertThat(numbers("nonconformityId", "other")).isEmpty();
    }

    @Test
    void badPagesAndOutsidersAreRefused() throws Exception {
        for (String[] bad : new String[][] {{"limit", "0"}, {"limit", "501"}, {"cursor", "nonsense"}, {"status", "lost"}, {"q", "P\0O"}}) {
            assertThat(status(get("/purchase-orders/search").param("projectId", project).param(bad[0], bad[1]), DEMO_OWNER)).as(bad[0]).isEqualTo(400);
        }
        assertThat(status(get("/purchase-orders/search"), DEMO_OWNER)).isEqualTo(400);
        assertThat(status(get("/purchase-orders/supplier-summary").param("projectId", project).param("spendDays", "-1"), DEMO_OWNER)).isEqualTo(400);
        assertThat(status(get("/purchase-orders/item-prices").param("projectId", project), DEMO_OWNER)).isEqualTo(400);
        for (String path : List.of("search", "supplier-summary", "supplier-names", "item-prices")) {
            assertThat(status(get("/purchase-orders/" + path).param("projectId", project).param("itemId", flour), "outsider")).as(path).isEqualTo(403);
        }
    }

    @Test
    void theSuppliersSumsCountEveryOrder() throws Exception {
        JsonNode summary = data(get("/purchase-orders/supplier-summary").param("projectId", project));
        assertThat(summary.path("anyDelivery").asBoolean()).isTrue();
        assertThat(summary.path("delivery")).hasSize(2);
        assertThat(summary.path("delivery").get(0).path("supplierName").asText()).isEqualTo("Mill Co");
        assertThat(summary.path("delivery").get(0).path("received").asInt()).isEqualTo(105);
        assertThat(summary.path("delivery").get(0).path("onTimeLast").asInt()).isEqualTo(105);
        // 115 salt orders of ten at 2, 105 of them received, 3 sent back.
        JsonNode spend = summary.path("spend").get(0);
        assertThat(spend.path("supplierName").asText()).isEqualTo("Salt_Works");
        assertThat(spend.path("orders").asInt()).isEqualTo(115);
        assertThat(spend.path("ordered").asInt()).isEqualTo(2300);
        assertThat(spend.path("received").asInt()).isEqualTo(2100);
        assertThat(spend.path("returned").asInt()).isEqualTo(6);
        assertThat(summary.path("credits")).hasSize(1);
        assertThat(summary.path("credits").get(0).path("due").asInt()).isEqualTo(6);
        assertThat(summary.path("pricedItems").findValuesAsText("itemCode")).containsExactly("FLOUR", "SALT");

        // A kept credit is no longer due; withdrawn, it is again.
        jdbc.update("insert into purchase_credit(return_id, purchase_order_id, amount, credited_by, credited_at) values (?, ?, 6, ?, now())",
            project + "-back", project + "-7", DEMO_OWNER);
        assertThat(data(get("/purchase-orders/supplier-summary").param("projectId", project)).path("credits")).isEmpty();
        jdbc.update("""
            insert into purchase_credit_change(change_id, return_id, purchase_order_id, amount, reason, changed_by, changed_at)
            values (?, ?, ?, null, 'Not given', ?, now())
            """, project + "-change", project + "-back", project + "-7", DEMO_OWNER);
        assertThat(data(get("/purchase-orders/supplier-summary").param("projectId", project)).path("credits")).hasSize(1);

        // Nothing placed in the period, yet something was ever.
        jdbc.update("update purchase_order set ordered_at = now() - interval '40 days' where project_id = ?", project);
        JsonNode recent = data(get("/purchase-orders/supplier-summary").param("projectId", project).param("spendDays", "30").param("deliveryDays", "30"));
        assertThat(recent.path("spend")).isEmpty();
        assertThat(recent.path("anySpend").asBoolean()).isTrue();
        assertThat(recent.path("delivery")).hasSize(2);
    }

    @Test
    void pricesAndNamesComeFromTheOrders() throws Exception {
        jdbc.update("update purchase_order set supplier_name = 'MILL CO', ordered_at = now() where purchase_order_id = ?", project + "-230");
        jdbc.update("update purchase_order_line set unit_price = 1.5 where line_id = ?", project + "-l230");
        jdbc.update("update purchase_order set status = 'cancelled', ended_by = 'x', end_reason = 'x' where purchase_order_id = ?", project + "-228");

        JsonNode prices = data(get("/purchase-orders/item-prices").param("projectId", project).param("itemId", flour));
        assertThat(prices.path("suppliers")).hasSize(1);
        JsonNode mill = prices.path("suppliers").get(0);
        assertThat(mill.path("supplierName").asText()).isEqualTo("MILL CO");
        assertThat(mill.path("lastPrice").decimalValue()).isEqualByComparingTo("1.5");
        assertThat(mill.path("lastOrder").asText()).isEqualTo("PO-0230");
        assertThat(mill.path("lowestPrice").decimalValue()).isEqualByComparingTo("1");
        assertThat(mill.path("orders").asInt()).isEqualTo(114);
        assertThat(prices.path("history")).hasSize(10);
        assertThat(prices.path("history").get(0).path("orderNumber").asText()).isEqualTo("PO-0230");

        // Once each, as the newest order writes it.
        JsonNode names = data(get("/purchase-orders/supplier-names").param("projectId", project));
        assertThat(names).extracting(JsonNode::asText).containsExactly("MILL CO", "Salt_Works");
    }

    /** Drafts, cancelled orders and lines without a price are not prices paid; days are the project's, Seoul's here (PO49). */
    @Test
    void pricesCompareWhatEachSupplierWasPaid() throws Exception {
        jdbc.update("update purchase_order set status = 'draft', ordered_at = null where project_id = ?", project);
        placed(2, "Mill Co", "received", "2041-09-01T09:00:00Z", "2.5");
        placed(3, "Salt Works ", "ordered", "2041-09-05T09:00:00Z", "2.2");
        // Seoul's 10th; the newest from Mill Co, spelt in lower case.
        placed(4, "mill co", "closed", "2041-09-09T20:00:00Z", "2.7");
        placed(5, "Gone Co", "cancelled", "2041-09-06T09:00:00Z", "1");
        placed(6, "Mill Co", "received", "2041-09-07T09:00:00Z", null);

        JsonNode prices = data(get("/purchase-orders/item-prices").param("projectId", project).param("itemId", flour));
        assertThat(prices.path("history")).extracting(one -> one.path("date").asText() + " " + one.path("supplierName").asText() + " "
            + one.path("orderNumber").asText() + " " + one.path("unitPrice").decimalValue().stripTrailingZeros()).containsExactly(
            "2041-09-10 mill co PO-0004 2.7", "2041-09-05 Salt Works PO-0003 2.2", "2041-09-01 Mill Co PO-0002 2.5");
        // The cheapest last price first.
        assertThat(prices.path("suppliers")).extracting(one -> one.path("supplierName").asText() + " " + one.path("lastDate").asText() + " "
            + one.path("lastOrder").asText() + " " + one.path("lowestPrice").decimalValue().stripTrailingZeros() + " "
            + one.path("orders").asInt()).containsExactly("Salt Works 2041-09-05 PO-0003 2.2 1", "mill co 2041-09-10 PO-0004 2.5 2");
        assertThat(data(get("/purchase-orders/supplier-summary").param("projectId", project)).path("pricedItems").findValuesAsText("itemCode"))
            .containsExactly("FLOUR");
        assertThat(data(get("/purchase-orders/item-prices").param("projectId", project).param("itemId", salt)).path("suppliers")).isEmpty();
    }

    private void placed(int number, String supplier, String status, String orderedAt, String price) {
        jdbc.update("update purchase_order set supplier_name = ?, status = ?, ordered_at = ?::timestamptz, ended_by = 'x', end_reason = 'x' "
            + "where purchase_order_id = ?", supplier, status, orderedAt, project + "-" + number);
        jdbc.update("update purchase_order_line set item_id = ?, unit_price = ?::numeric where line_id = ?", flour, price, project + "-l" + number);
    }

    /** Every order from the first page (or the cursor given) to the end. */
    private List<JsonNode> walk(String... params) throws Exception {
        List<JsonNode> found = new ArrayList<>();
        JsonNode page = search(params);
        page.path("items").forEach(found::add);
        for (int pages = 1; !page.path("nextCursor").isNull(); pages++) {
            assertThat(pages).isLessThan(100);
            String[] next = java.util.Arrays.copyOf(params, params.length + 2);
            for (int i = 0; i < params.length; i += 2) {
                if ("cursor".equals(params[i])) next = params.clone();
            }
            if (next.length == params.length) {
                for (int i = 0; i < next.length; i += 2) {
                    if ("cursor".equals(next[i])) next[i + 1] = page.path("nextCursor").asText();
                }
            } else {
                next[params.length] = "cursor";
                next[params.length + 1] = page.path("nextCursor").asText();
            }
            page = search(next);
            page.path("items").forEach(found::add);
        }
        return found;
    }

    private List<String> numbers(String... params) throws Exception {
        return walk(params).stream().map(one -> one.path("orderNumber").asText()).toList();
    }

    private JsonNode search(String... params) throws Exception {
        MockHttpServletRequestBuilder request = get("/purchase-orders/search").param("projectId", project);
        for (int i = 0; i < params.length; i += 2) {
            request.param(params[i], params[i + 1]);
        }
        return data(request);
    }

    private int status(MockHttpServletRequestBuilder request, String user) throws Exception {
        return mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(user))).andReturn().getResponse().getStatus();
    }

    private JsonNode data(MockHttpServletRequestBuilder request) throws Exception {
        var response = mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(200);
        return mapper.readTree(response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8)).path("data");
    }
}
