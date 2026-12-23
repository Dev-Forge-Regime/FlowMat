package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManagerFactory;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.MockMvcPrint;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * 수주 손익이 반제품 LOT를 만든 실행까지 따라가는 것(docs/architecture/adr/ADR-077-sales-margins.md): 밀가루(200)로 만든 반죽의
 * 실제 원가가 빵의 원가가 되고, 아래 단계 하나라도 모르면 위도 모른다.
 */
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
class SalesMarginMultiLevelIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    @Autowired private EntityManagerFactory entityManagerFactory;

    private String project;
    private String workflow;
    private String buyer;
    private int lots;

    /** Stock of one item under one LOT (or none). */
    private record Shelf(String item, String inventory, String lot, String lotNo) {
    }

    private record Use(Shelf from, int quantity) {
    }

    @BeforeEach
    void project() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        project = ok(post("/projects"), Map.of("projectName", "Levels " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        workflow = ok(post("/workflows"), Map.of("projectId", project, "workflowName", "Make " + tag)).path("workflowId").asText();
        buyer = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Buyer " + tag, "customer", true))
            .path("partnerId").asText();
    }

    @Test
    void anIntermediatesOwnCostIsFollowedThroughTwoAndThreeLevels() throws Exception {
        Shelf flour = flour(200);
        Shelf dough = make(item("dough", 300), 4, new Use(flour, 10));   // 500 each
        Shelf bread = make(item("bread", 900), 1, new Use(dough, 2));    // 1,000
        Shelf sandwich = make(item("sandwich", 900), 2, new Use(bread, 1));   // 500 each

        assertCost(sell(dough, 1), "500", "production");   // one level, as before
        assertCost(sell(bread, 1), "1000", "production");
        assertCost(sell(sandwich, 2), "1000", "production");
    }

    @Test
    void aBoughtIntermediateKeepsItsItemPrice() throws Exception {
        Shelf dough = bought(item("dough", 300), 10);
        Shelf bread = make(item("bread", 900), 1, new Use(dough, 2));
        assertCost(sell(bread, 1), "600", "production");
    }

    @Test
    void aByProductUsedAsAnInputKeepsItsItemPrice() throws Exception {
        String run = start(item("juice", 1), 1, new Use(flour(200), 1));
        Shelf peel = bought(item("peel", 70), 1);
        output(run, peel, 2);
        ok(post("/production-runs/" + run + "/finish"), Map.of("actualOutputQty", 1));
        Shelf jam = make(item("jam", 900), 1, new Use(peel, 2));
        assertCost(sell(jam, 1), "140", "production");
    }

    @Test
    void anUnknownCostBelowLeavesEverythingAboveUnknownAndNamesTheLot() throws Exception {
        Shelf unpriced = bought(item("salt", null), 10);
        Shelf dough = make(item("dough", 300), 4, new Use(unpriced, 1));
        Shelf bread = make(item("bread", 900), 1, new Use(dough, 2), new Use(flour(200), 1));
        Shelf sandwich = make(item("sandwich", 900), 1, new Use(bread, 1));

        JsonNode line = sell(sandwich, 1);
        assertThat(line.path("basis").asText()).isEqualTo("unknown");
        assertThat(line.path("costComplete").asBoolean()).isFalse();
        assertThat(line.path("cost").decimalValue()).isEqualByComparingTo("0");
        // The deepest LOT whose own run could not be costed.
        assertThat(line.path("unknownCostLots")).extracting(JsonNode::asText).containsExactly(dough.lotNo());
    }

    @Test
    void oneIntermediateUsedOnTwoBranchesCountsOnBoth() throws Exception {
        Shelf dough = make(item("dough", 300), 4, new Use(flour(200), 10));   // 500
        Shelf crust = make(item("crust", 1), 1, new Use(dough, 1));
        Shelf topping = make(item("topping", 1), 1, new Use(dough, 2));
        Shelf pie = make(item("pie", 1), 1, new Use(crust, 1), new Use(topping, 1), new Use(dough, 1));
        assertCost(sell(pie, 1), "2000", "production");
    }

    @Test
    void roundingHappensOnceAtTheEnd() throws Exception {
        // 200 over 3 is 66.666..; 30,000 of them cost 2,000,000, not 30,000 x 66.6667.
        Shelf dough = make(item("dough", 300), 3, 100_000, new Use(flour(200), 1));
        Shelf bread = make(item("bread", 900), 1, new Use(dough, 30_000));
        assertCost(sell(bread, 1), "2000000", "production");
    }

    @Test
    void aLoopOfReworkIsUnknownNotEndless() throws Exception {
        Shelf first = make(item("paste", 300), 1, new Use(flour(200), 1));
        Shelf second = make(item("sauce", 300), 1, new Use(first, 1));
        // Rework: the run that made the first LOT also took the second one.
        String firstRun = runOf(first);
        jdbc.update("insert into production_run_item(production_run_item_id,production_run_id,item_id,lot_id,direction,planned_qty,"
            + "actual_qty,unit,cancelled_yn) values(?,?,?,?,'input',1,1,'ea','N')", UUID.randomUUID().toString(), firstRun,
            second.item(), second.lot());

        JsonNode line = sell(second, 1);
        assertThat(line.path("basis").asText()).isEqualTo("unknown");
        assertThat(line.path("costComplete").asBoolean()).isFalse();
    }

    @Test
    void tenLevelsAreFollowedAndTheEleventhIsUnknown() throws Exception {
        Shelf shelf = flour(200);
        List<Shelf> chain = new ArrayList<>();
        for (int level = 1; level <= 11; level++) {
            shelf = make(item("step" + level, 1), 1, new Use(shelf, 1));
            chain.add(shelf);
        }
        assertCost(sell(chain.get(9), 1), "200", "production");
        assertThat(sell(chain.get(10), 1).path("basis").asText()).isEqualTo("unknown");
    }

    @Test
    void moreLotsOfOneRunSendNoMoreStatements() throws Exception {
        List<Long> counts = new ArrayList<>();
        for (int count : new int[] {1, 5}) {
            project();   // A project of its own, so the call reads this chain only.
            List<Shelf> dough = outputs(item("dough", 300), count, new Use(flour(200), 1));
            Shelf bread = make(item("bread", 900), 1, dough.stream().map(shelf -> new Use(shelf, 1)).toArray(Use[]::new));
            assertCost(sell(bread, 1), "200", "production");
            counts.add(statements());
        }
        assertThat(counts.get(1)).as("Five LOTs must not send more statements than one (%s)", counts).isEqualTo(counts.get(0));
    }

    @Test
    void theRunsOwnCostScreenAgreesWithTheMarginForTheOwner() throws Exception {
        Shelf dough = make(item("dough", 300), 4, new Use(flour(200), 10));   // 500 each
        Shelf boughtDough = bought(dough.item(), 5);
        Shelf bread = make(item("bread", 900), 1, new Use(dough, 2));
        Shelf loaf = make(item("loaf", 900), 1, new Use(dough, 1), new Use(boughtDough, 1));

        JsonNode cost = ok(get("/production-runs/" + runOf(bread) + "/cost"), null);
        assertThat(cost.path("madeLotCosts").asText()).isEqualTo("APPLIED");
        assertThat(cost.path("materialCost").decimalValue()).isEqualByComparingTo("1000");
        assertThat(cost.path("costPerUnit").decimalValue()).isEqualByComparingTo("1000");
        assertThat(cost.path("lines").get(0).path("unitCost").decimalValue()).isEqualByComparingTo("500");
        assertThat(cost.path("lines").get(0).path("costSource").asText()).isEqualTo("MADE_RUN");
        assertCost(sell(bread, 1), "1000", "production");

        // One made and one bought dough: 500 + 300, on one line for the item.
        JsonNode mixed = ok(get("/production-runs/" + runOf(loaf) + "/cost"), null).path("lines").get(0);
        assertThat(mixed.path("costSource").asText()).isEqualTo("MIXED");
        assertThat(mixed.path("cost").decimalValue()).isEqualByComparingTo("800");
        assertThat(mixed.path("unitCost").decimalValue()).isEqualByComparingTo("400");

        // A run of bought inputs says nothing about made LOTs.
        JsonNode plain = ok(get("/production-runs/" + runOf(dough) + "/cost"), null);
        assertThat(plain.has("madeLotCosts")).isFalse();
        assertThat(plain.path("lines").get(0).path("costSource").asText()).isEqualTo("ITEM_PRICE");
    }

    @Test
    void anUnknownMadeCostShowsAsUnknownNotZero() throws Exception {
        Shelf dough = make(item("dough", 300), 4, new Use(bought(item("salt", null), 10), 1));
        Shelf bread = make(item("bread", 900), 1, new Use(dough, 2));
        JsonNode cost = ok(get("/production-runs/" + runOf(bread) + "/cost"), null);
        assertThat(cost.path("costComplete").asBoolean()).isFalse();
        assertThat(cost.path("costPerUnit").isNull()).isTrue();
        assertThat(cost.path("lines").get(0).path("cost").isNull()).isTrue();
        assertThat(cost.path("lines").get(0).path("unitCost").isNull()).isTrue();
    }

    /** A made LOT's unit cost holds its run's labor, which only the owner may see (ADR-025). */
    @Test
    void onlyTheOwnerSeesWhatMadeLotsCost() throws Exception {
        wage();
        String doughItem = item("dough", 300);
        String run = start(doughItem, 4, new Use(flour(200), 10));
        work(run);   // 30 minutes at 60 an hour: 30 more on the batch.
        Shelf dough = bought(doughItem, 1);
        output(run, dough, 4);
        ok(post("/production-runs/" + run + "/finish"), Map.of("actualOutputQty", 4));
        String breadRun = runOf(make(item("bread", 900), 1, new Use(dough, 2)));

        JsonNode owner = ok(get("/production-runs/" + breadRun + "/cost"), null);
        assertThat(owner.path("materialCost").decimalValue()).isEqualByComparingTo("1015");
        for (String role : List.of("editor", "viewer")) {
            JsonNode seen = ok(member(role), get("/production-runs/" + breadRun + "/cost"), null);
            assertThat(seen.path("madeLotCosts").asText()).isEqualTo("OWNER_ONLY");
            assertThat(seen.path("materialCost").decimalValue()).isEqualByComparingTo("600");   // 2 x the item price
            assertThat(seen.path("lines").get(0).path("unitCost").decimalValue()).isEqualByComparingTo("300");
            assertThat(seen.path("lines").get(0).path("costSource").asText()).isEqualTo("ITEM_PRICE");
            assertThat(seen.toString()).doesNotContain("507.5", "1015");
        }
    }

    @Test
    void moreRunsSendNoMoreStatements() throws Exception {
        List<Long> counts = new ArrayList<>();
        for (int count : new int[] {1, 4}) {
            project();
            wage();
            String oven = ok(post("/equipments"), Map.of("projectId", project, "equipmentName", "Oven " + UUID.randomUUID(),
                "equipmentType", "machine")).path("equipmentId").asText();
            ok(put("/equipments/" + oven + "/hourly-cost"), Map.of("hourlyCost", 60, "expectedVersion", 0));
            Shelf flour = flour(200);
            String dough = item("dough", 300);
            List<Shelf> made = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                String run = start(dough, 1, new Use(flour, 1));
                work(run);
                ok(post("/production-runs/" + run + "/equipment-time"), Map.of("requestId", UUID.randomUUID().toString(),
                    "runningMinutes", 20, "equipmentId", oven));
                ok(post("/production-runs/" + run + "/setups"), Map.of("requestId", UUID.randomUUID().toString(),
                    "setupMinutes", 10, "equipmentId", oven));
                Shelf shelf = bought(dough, 1);
                output(run, shelf, 1);
                ok(post("/production-runs/" + run + "/finish"), Map.of("actualOutputQty", 1));
                made.add(shelf);
            }
            Shelf bread = make(item("bread", 900), 1, made.stream().map(shelf -> new Use(shelf, 1)).toArray(Use[]::new));
            // Each dough: 200 flour + 30 labor + 20 running + 10 setup.
            assertCost(sell(bread, 1), String.valueOf(260 * count), "production");
            counts.add(statements());
        }
        assertThat(counts.get(1)).as("Four runs below must not send more statements than one (%s)", counts)
            .isEqualTo(counts.get(0));
    }

    private void wage() throws Exception {
        ok(put("/projects/" + project + "/workers/" + DEMO_OWNER + "/labor-rates"), Map.of("hourlyRate", 60, "fromStart", true));
    }

    private void work(String run) throws Exception {
        ok(post("/production-runs/" + run + "/labor"), Map.of("requestId", UUID.randomUUID().toString(), "workedMinutes", 30));
    }

    private String member(String role) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), project, id, role);
        return id;
    }

    private String item(String name, Integer unitCost) throws Exception {
        var body = new java.util.HashMap<String, Object>(Map.of("projectId", project, "itemCode",
            name + "-" + UUID.randomUUID().toString().substring(0, 8), "itemName", name, "itemType", "finished_good",
            "unitId", "unit_ea", "lotManageYn", "Y"));
        if (unitCost != null) body.put("unitCost", unitCost);
        return ok(post("/items"), body).path("itemId").asText();
    }

    private Shelf bought(String item, int quantity) throws Exception {
        String lotNo = "L" + (++lots) + "-" + UUID.randomUUID().toString().substring(0, 6);
        String lot = ok(post("/lots"), Map.of("projectId", project, "itemId", item, "lotNo", lotNo)).path("lotId").asText();
        String inventory = ok(post("/inventories"), Map.of("projectId", project, "itemId", item, "quantity", quantity,
            "location", "S" + lots, "lotId", lot)).path("inventoryId").asText();
        return new Shelf(item, inventory, lot, lotNo);
    }

    private Shelf flour(int unitCost) throws Exception {
        return bought(item("flour", unitCost), 1000);
    }

    private Shelf make(String item, int output, Use... inputs) throws Exception {
        return make(item, output, 1, inputs);
    }

    /** An actual run of the item that takes the inputs and records {@code output} into a new LOT already holding {@code held}. */
    private Shelf make(String item, int output, int held, Use... inputs) throws Exception {
        String run = start(item, output, inputs);
        Shelf shelf = bought(item, held);
        output(run, shelf, output);
        ok(post("/production-runs/" + run + "/finish"), Map.of("actualOutputQty", output));
        return shelf;
    }

    /** One run whose output of {@code count} is recorded one each into as many LOTs. */
    private List<Shelf> outputs(String item, int count, Use... inputs) throws Exception {
        String run = start(item, count, inputs);
        List<Shelf> shelves = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            Shelf shelf = bought(item, 1);
            output(run, shelf, 1);
            shelves.add(shelf);
        }
        ok(post("/production-runs/" + run + "/finish"), Map.of("actualOutputQty", count));
        return shelves;
    }

    private String start(String item, int planned, Use... inputs) throws Exception {
        String run = ok(post("/production-runs/start"), Map.of("projectId", project, "workflowId", workflow, "targetItemId", item,
            "plannedOutputQty", planned)).path("productionRunId").asText();
        for (Use use : inputs) {
            ok(post("/production-runs/" + run + "/items"), Map.of("itemId", use.from().item(), "inventoryId", use.from().inventory(),
                "lotId", use.from().lot(), "direction", "input", "unit", "ea", "plannedQty", use.quantity(),
                "actualQty", use.quantity()));
        }
        return run;
    }

    private void output(String run, Shelf shelf, int quantity) throws Exception {
        ok(post("/production-runs/" + run + "/items"), Map.of("itemId", shelf.item(), "inventoryId", shelf.inventory(),
            "lotId", shelf.lot(), "direction", "output", "unit", "ea", "plannedQty", quantity, "actualQty", quantity));
    }

    private String runOf(Shelf shelf) {
        return jdbc.queryForObject("select production_run_id from lot_master where lot_id = ?", String.class, shelf.lot());
    }

    /** Sells and ships the quantity from the shelf in an order of its own; the order's margin line. */
    private JsonNode sell(Shelf shelf, int quantity) throws Exception {
        String today = calendar.today(project).toString();
        JsonNode order = ok(post("/sales-orders"), Map.of("projectId", project, "partnerId", buyer, "orderDate", today,
            "lines", List.of(Map.of("itemId", shelf.item(), "quantity", quantity, "unitPrice", 10))));
        String orderId = order.path("salesOrderId").asText();
        ok(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0));
        ok(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today, "requestId", UUID.randomUUID().toString(),
            "lines", List.of(Map.of("orderLineId", order.path("lines").get(0).path("lineId").asText(),
                "inventoryId", shelf.inventory(), "quantity", quantity))));
        for (JsonNode found : ok(get("/sales-margins").param("projectId", project), null)) {
            if (orderId.equals(found.path("salesOrderId").asText())) return found.path("lines").get(0);
        }
        throw new AssertionError("No margin for " + orderId);
    }

    private static void assertCost(JsonNode line, String cost, String basis) {
        assertThat(line.path("cost").decimalValue()).isEqualByComparingTo(new BigDecimal(cost));
        assertThat(line.path("basis").asText()).isEqualTo(basis);
        assertThat(line.path("costComplete").asBoolean()).isTrue();
        assertThat(line.has("unknownCostLots")).isFalse();
    }

    /** SQL statements the margins call sends, the fewest of three: the count is the whole application's. */
    private long statements() throws Exception {
        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        boolean enabled = statistics.isStatisticsEnabled();
        statistics.setStatisticsEnabled(true);
        try {
            long fewest = Long.MAX_VALUE;
            for (int run = 0; run < 3; run++) {
                long before = statistics.getPrepareStatementCount();
                ok(get("/sales-margins").param("projectId", project), null);
                fewest = Math.min(fewest, statistics.getPrepareStatementCount() - before);
            }
            return fewest;
        } finally {
            statistics.setStatisticsEnabled(enabled);
        }
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return ok(DEMO_OWNER, request, body);
    }

    private JsonNode ok(String user, MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode envelope = mapper.readTree(response.getContentAsByteArray());
        assertThat(response.getStatus()).as(envelope.path("message").asText()).isEqualTo(200);
        return envelope.path("data");
    }
}
