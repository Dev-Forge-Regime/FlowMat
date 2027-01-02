package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManagerFactory;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.batch.StockAlertBatchService;
import org.myweb.flowmat.domain.catalog.domain.entity.Item;
import org.myweb.flowmat.domain.catalog.repository.ItemRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ErpMoves;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.EntityManagerFactoryUtils;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.utility.MountableFile;

/**
 * A project whose ERP moved out of FlowMat (docs/architecture/adr/ADR-124-erp-moved-mark.md), marked and given back with the operator's
 * own scripts. That every ERP endpoint refuses is {@link ProjectWriteIsolationSweepIntegrationTest}'s; here are the writes that reach
 * ERP records from elsewhere, what must go on working, and the order of a write and a mark that come at once.
 */
@AutoConfigureMockMvc
class ErpMovedIntegrationTest extends IntegrationTestSupport {
    private static final Path SCRIPTS = Path.of("..", "scripts", "product-move").toAbsolutePath().normalize();

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private EntityManagerFactory entities;
    @Autowired private PlatformTransactionManager transactions;
    @Autowired private ItemRepository items;
    @Autowired private ErpMoves moves;
    @Autowired private StockAlertBatchService alerts;

    private String tag;
    private String project;
    private String item;
    private String stock;

    @BeforeEach
    void aProjectWithStock() throws Exception {
        tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        project = project();
        item = item(project, "MOVE-" + tag);
        stock = ok(post("/inventories"), Map.of("projectId", project, "itemId", item, "location", "A-" + tag, "quantity", 10))
            .path("inventoryId").asText();
    }

    @AfterEach
    void unmarked() {
        ProductMoves.forget(jdbc, project);
    }

    @Test
    void theOperatorsScriptsMarkAProjectAndGiveItBackWithoutARestart() throws Exception {
        assertThat(ok(get("/projects/" + project + "/edition"), null).path("moves")).isEmpty();
        assertThat(script("moved.sql", project, "Kim Operator").getExitCode()).isZero();

        JsonNode move = ok(get("/projects/" + project + "/edition"), null).path("moves").path(0);
        assertThat(move.path("product").asText()).isEqualTo("erp");
        assertThat(move.path("movedAt").asText()).isNotBlank();
        assertThat(move.path("url").asText()).isEqualTo("https://erp.example.test/");
        assertThat(jdbc.queryForObject("select moved_by from project_product_move where project_id = ?", String.class, project))
            .isEqualTo("Kim Operator");
        refused(post("/items"), itemBody(project, "NEW-" + tag));
        assertThat(ok(get("/items/" + item), null).path("itemCode").asText()).isEqualTo("MOVE-" + tag);

        // Marked twice: stopped, and the first mark stays.
        ExecResult again = script("moved.sql", project, "Somebody Else");
        assertThat(again.getExitCode()).as(again.getStderr()).isNotZero();
        assertThat(jdbc.queryForObject("select moved_by from project_product_move where project_id = ?", String.class, project))
            .isEqualTo("Kim Operator");
        assertThat(script("moved.sql", "no-such-project", "Kim Operator").getExitCode()).isNotZero();

        assertThat(script("returned.sql", project, "Kim Operator").getExitCode()).isZero();
        ok(post("/items"), itemBody(project, "NEW-" + tag));
        assertThat(ok(get("/projects/" + project + "/edition"), null).path("moves")).isEmpty();
        assertThat(script("returned.sql", project, "Kim Operator").getExitCode()).isNotZero();

        // It can move again.
        assertThat(script("moved.sql", project, "Lee Operator").getExitCode()).isZero();
        refused(post("/items"), itemBody(project, "NEWER-" + tag));
    }

    @Test
    void aWriteThatBeganFirstFinishesAndOneAfterTheMarkIsRefused() throws Exception {
        String other = project();
        CountDownLatch written = new CountDownLatch(1);
        CountDownLatch goOn = new CountDownLatch(1);
        CompletableFuture<Void> first = CompletableFuture.runAsync(() -> new TransactionTemplate(transactions).executeWithoutResult(status -> {
            rename(item, "Written first");
            written.countDown();
            await(goOn);
        }));
        CompletableFuture<ExecResult> mark = null;
        try {
            assertThat(written.await(20, TimeUnit.SECONDS)).isTrue();
            mark = CompletableFuture.supplyAsync(() -> script("moved.sql", project, "Kim Operator"));
            untilTheMarkWaits();
            // While the mark waits, a new write of this project is told to try again and another company's does not wait.
            MockHttpServletResponse between = send(post("/items"), itemBody(project, "BETWEEN-" + tag));
            assertThat(between.getStatus()).isEqualTo(409);
            assertThat(message(between)).contains("옮기는 작업");
            ok(post("/items"), itemBody(other, "OTHER-" + tag));
            assertThat(mark).isNotDone();
        } finally {
            goOn.countDown();
        }
        first.get(20, TimeUnit.SECONDS);
        assertThat(mark.get(20, TimeUnit.SECONDS).getExitCode()).isZero();

        assertThat(nameOf(item)).isEqualTo("Written first");
        refused(post("/items"), itemBody(project, "AFTER-" + tag));
        ok(post("/items"), itemBody(other, "OTHER2-" + tag));
    }

    @Test
    void aTransactionFromBeforeTheReturnDoesNotWriteAfterIt() {
        ProductMoves.moved(jdbc, project);
        TransactionTemplate writing = new TransactionTemplate(transactions);
        assertThatThrownBy(() -> writing.executeWithoutResult(status -> {
            // Read while the ERP was away: what the return puts back is not in it.
            Item old = items.findById(item).orElseThrow();
            CompletableFuture.runAsync(() -> ProductMoves.returned(jdbc, project)).join();
            old.setItemName("Old copy");
            items.saveAndFlush(old);
        })).hasMessageContaining("방금 FlowMat으로 돌아왔습니다");
        assertThat(nameOf(item)).isNotEqualTo("Old copy");

        writing.executeWithoutResult(status -> rename(item, "Fresh"));
        assertThat(nameOf(item)).isEqualTo("Fresh");
    }

    @Test
    void productionCannotWriteTheStockOfAMovedProjectAndEverythingElseWorks() throws Exception {
        String workflow = ok(post("/workflows"), Map.of("projectId", project, "workflowName", "Line " + tag)).path("workflowId").asText();
        String run = ok(post("/production-runs/start"), Map.of("projectId", project, "workflowId", workflow, "plannedOutputQty", 1))
            .path("productionRunId").asText();
        Map<String, Object> used = Map.of("itemId", item, "inventoryId", stock, "direction", "input", "unit", "kg", "plannedQty", 1, "actualQty", 1);
        String partner = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true))
            .path("partnerId").asText();
        ok(post("/production-runs/" + run + "/items"), used);
        String quote = ok(post("/sales-orders"), order(partner)).path("salesOrderId").asText();

        ProductMoves.moved(jdbc, project);
        Map<String, String> before = ProductMoves.erpRecords(jdbc, entities, project);

        refused(post("/production-runs/" + run + "/items"), used);
        assertThat(ok(get("/production-runs/" + run + "/items"), null)).as("nothing half done").hasSize(1);
        refused(post("/sales-orders"), order(partner));
        refused(post("/sales-orders/" + quote + "/confirm"), Map.of("expectedVersion", 0));

        // The CRM, the flows, production's own records and the project are still here.
        String deal = ok(post("/opportunities"), deal(partner, "Weekly bread")).path("opportunityId").asText();
        assertThat(ok(post("/opportunities/" + deal + "/quote"), Map.of("salesOrderId", quote)).path("stage").asText()).isEqualTo("proposal");
        ok(post("/workflows"), Map.of("projectId", project, "workflowName", "Second line " + tag));
        ok(post("/work-orders"), Map.of("projectId", project, "workflowId", workflow, "workOrderTitle", "Batch", "targetQuantity", 2));
        ok(put("/projects/" + project + "/edition"), Map.of("erp", true, "mes", true, "flow", true, "expectedVersion", 0));
        assertThat(ProductMoves.erpRecords(jdbc, entities, project)).isEqualTo(before);

        ProductMoves.returned(jdbc, project);
        ok(post("/production-runs/" + run + "/items"), used);
        ok(post("/sales-orders/" + quote + "/confirm"), Map.of("expectedVersion", 0));
    }

    @Test
    void nobodyIsToldAboutTheStockOfAMovedProject() {
        jdbc.update("update inventory set min_threshold = 50 where inventory_id = ?", stock);
        ProductMoves.moved(jdbc, project);
        alerts.sweep();
        assertThat(openAlerts()).isZero();

        ProductMoves.returned(jdbc, project);
        alerts.sweep();
        assertThat(openAlerts()).isOne();

        // An alert that was open stays as it was, though the stock here would now close it.
        ProductMoves.moved(jdbc, project);
        jdbc.update("update inventory set min_threshold = 1 where inventory_id = ?", stock);
        alerts.sweep();
        assertThat(openAlerts()).isOne();
    }

    @Test
    void aWriteThatNamesNoProjectAndPassedNoGateIsAMistake() {
        TransactionTemplate writing = new TransactionTemplate(transactions);
        assertThatThrownBy(() -> writing.executeWithoutResult(status -> {
            var em = EntityManagerFactoryUtils.getTransactionalEntityManager(entities);
            em.createQuery("delete from SalesOrderLine l where l.salesOrderId = 'none'").executeUpdate();
        })).hasMessageContaining("sales_order_line").hasMessageContaining("requireErpHere");
        writing.executeWithoutResult(status -> {
            moves.requireErpHere(project);
            var em = EntityManagerFactoryUtils.getTransactionalEntityManager(entities);
            em.createQuery("delete from SalesOrderLine l where l.salesOrderId = 'none'").executeUpdate();
        });
    }

    private void rename(String itemId, String name) {
        Item found = items.findById(itemId).orElseThrow();
        found.setItemName(name);
        items.saveAndFlush(found);
    }

    private String nameOf(String itemId) {
        return jdbc.queryForObject("select item_name from item where item_id = ?", String.class, itemId);
    }

    private int openAlerts() {
        return jdbc.queryForObject("select count(*) from stock_alert where project_id = ? and resolved_yn = 'N'", Integer.class, project);
    }

    private void untilTheMarkWaits() throws InterruptedException {
        for (int i = 0; i < 200; i++) {
            if (jdbc.queryForObject("select count(*) from pg_locks where locktype = 'advisory' and not granted", Integer.class) > 0) {
                return;
            }
            Thread.sleep(50);
        }
        throw new AssertionError("The mark never waited for the write that began first.");
    }

    private static void await(CountDownLatch latch) {
        try {
            assertThat(latch.await(40, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    /** One of scripts/product-move, run with psql as an operator would. */
    private static ExecResult script(String name, String project, String by) {
        try {
            POSTGRES.copyFileToContainer(MountableFile.forHostPath(SCRIPTS.resolve(name)), "/tmp/" + name);
            return POSTGRES.execInContainer("psql", "-U", POSTGRES.getUsername(), "-d", POSTGRES.getDatabaseName(), "-v", "project=" + project,
                "-v", "product=erp", "-v", "by=" + by, "-f", "/tmp/" + name);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private String project() throws Exception {
        return ok(post("/projects"), Map.of("projectName", "Moved " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
    }

    private String item(String projectId, String code) throws Exception {
        return ok(post("/items"), itemBody(projectId, code)).path("itemId").asText();
    }

    private static Map<String, Object> itemBody(String projectId, String code) {
        return Map.of("projectId", projectId, "itemCode", code, "itemName", "Flour", "unitId", "unit_kg");
    }

    private Map<String, Object> order(String partner) {
        return Map.of("projectId", project, "partnerId", partner, "orderDate", LocalDate.now().toString(),
            "lines", List.of(Map.of("itemId", item, "quantity", "1", "unitPrice", "1000")));
    }

    private Map<String, Object> deal(String partner, String title) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("projectId", project);
        body.put("partnerId", partner);
        body.put("title", title);
        return body;
    }

    private void refused(MockHttpServletRequestBuilder request, Object body) throws Exception {
        MockHttpServletResponse response = send(request, body);
        assertThat(response.getStatus()).as(message(response)).isEqualTo(409);
        assertThat(message(response)).contains(ProductMoves.REFUSAL);
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        MockHttpServletResponse response = send(request, body);
        assertThat(response.getStatus()).as(response.getContentAsString(StandardCharsets.UTF_8)).isEqualTo(200);
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8)).path("data");
    }

    private String message(MockHttpServletResponse response) throws Exception {
        return mapper.readTree(response.getContentAsString(StandardCharsets.UTF_8)).path("message").asText();
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        }
        return mvc.perform(request).andReturn().getResponse();
    }
}
