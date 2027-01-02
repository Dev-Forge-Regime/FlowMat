package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;
import org.junit.jupiter.api.Test;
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
 * What customers call our items (docs/architecture/adr/ADR-119-customer-item-codes.md): one code an item and one item a code within
 * a customer, and documents keep the code they were written with.
 */
@AutoConfigureMockMvc
class CustomerItemCodeIntegrationTest extends IntegrationTestSupport {
    private static final String DAY = "2026-12-01";
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private PlatformTransactionManager transactions;
    private String project;
    private String bread;
    private String cake;
    private String bakery;

    @Test
    void aCodeNamesOneItemWithinACustomer() throws Exception {
        start();
        String cafe = customer("Cafe");
        JsonNode added = send(post("/customer-item-codes"), code(bakery, bread, " B-100 ", "Loaf"), 200);
        assertThat(added.path("customerItemCode").asText()).isEqualTo("B-100");
        send(post("/customer-item-codes"), code(bakery, bread, "B-200", null), 409);
        send(post("/customer-item-codes"), code(bakery, cake, "b-100", null), 409);
        send(post("/customer-item-codes"), code(bakery, cake, " ", null), 400);
        send(post("/customer-item-codes"), code(bakery, cake, "x".repeat(51), null), 400);
        // Another customer may use the same code for something else.
        send(post("/customer-item-codes"), code(cafe, cake, "B-100", null), 200);
        JsonNode second = send(post("/customer-item-codes"), code(bakery, cake, "C-7", null), 200);
        assertThat(codesOf(bakery)).containsExactly("B-100", "C-7");

        String path = "/customer-item-codes/" + second.path("codeId").asText();
        send(put(path), Map.of("customerItemCode", "B-100", "expectedVersion", 0), 409);
        send(put(path), Map.of("customerItemCode", "C-8"), 400);
        // Its own code in other letters is not taken by another.
        assertThat(send(put(path), Map.of("customerItemCode", "c-7", "expectedVersion", 0), 200).path("version").asInt()).isEqualTo(1);
        send(put(path), Map.of("customerItemCode", "C-9", "expectedVersion", 0), 409);
        send(delete(path), null, 200);
        send(delete(path), null, 404);
        assertThat(codesOf(bakery)).containsExactly("B-100");
    }

    @Test
    void ofTwoChangesAtOnceFromTheSameVersionOneWins() throws Exception {
        start();
        String path = "/customer-item-codes/" + send(post("/customer-item-codes"), code(bakery, bread, "B-0", null), 200).path("codeId").asText();
        // The customer's lock is held until both wait for it, so each has read all it reads before the lock.
        List<CompletableFuture<Integer>> both = new ArrayList<>();
        new TransactionTemplate(transactions).executeWithoutResult(held -> {
            jdbc.queryForObject("select 1 from pg_advisory_xact_lock(hashtext(?))", Integer.class, "customer-item-code|" + project + "|" + bakery);
            for (String typed : List.of("B-1", "B-2")) {
                both.add(CompletableFuture.supplyAsync(() -> statusOf(put(path), Map.of("customerItemCode", typed, "expectedVersion", 0))));
            }
            long until = System.nanoTime() + TimeUnit.SECONDS.toNanos(30);
            while (waiting() < 2 && System.nanoTime() < until) {
                LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(20));
            }
            assertThat(waiting()).isEqualTo(2);
        });
        List<Integer> answers = List.of(both.get(0).get(30, TimeUnit.SECONDS), both.get(1).get(30, TimeUnit.SECONDS));
        assertThat(answers).containsExactlyInAnyOrder(200, 409);
        JsonNode saved = send(get("/customer-item-codes").param("projectId", project).param("partnerId", bakery), null, 200).get(0);
        assertThat(saved.path("customerItemCode").asText()).isEqualTo(answers.get(0) == 200 ? "B-1" : "B-2");
        assertThat(saved.path("version").asInt()).isEqualTo(1);
    }

    /** How many wait for this customer's lock. */
    private int waiting() {
        return jdbc.queryForObject("select count(*) from pg_locks where locktype = 'advisory' and not granted and objid = "
            + "(hashtext(?)::bigint & 4294967295)::oid", Integer.class, "customer-item-code|" + project + "|" + bakery);
    }

    private int statusOf(MockHttpServletRequestBuilder request, Object body) {
        try {
            return mvc.perform(request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))
                .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body))).andReturn().getResponse().getStatus();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void aDocumentKeepsTheCodeItWasWrittenWith() throws Exception {
        start();
        send(put("/billing-profiles/" + project), Map.of("companyName", "Codes", "businessNumber", "123-45-67891"), 200);
        String stock = send(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 10, "location", "FG"), 200)
            .path("inventoryId").asText();
        JsonNode order = send(post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", DAY,
            "lines", List.of(Map.of("itemId", bread, "quantity", 5, "unitPrice", 1000))), 200);
        String orderId = order.path("salesOrderId").asText();
        assertThat(order.path("lines").get(0).path("customerItemCode").isNull()).isTrue();
        send(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        String line = order.path("lines").get(0).path("lineId").asText();

        JsonNode plain = ship(orderId, line, stock);
        assertThat(plain.path("lines").get(0).path("customerItemCode").isNull()).isTrue();
        JsonNode code = send(post("/customer-item-codes"), code(bakery, bread, "B-100", "Loaf"), 200);
        JsonNode coded = ship(orderId, line, stock);
        assertThat(coded.path("lines").get(0).path("customerItemCode").asText()).isEqualTo("B-100");
        send(put("/customer-item-codes/" + code.path("codeId").asText()), Map.of("customerItemCode", "B-101", "expectedVersion", 0), 200);

        // The invoice says what each delivery note said, and neither follows the change; nor does the confirmed order.
        JsonNode invoice = send(post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery, "issueDate", DAY, "taxType",
            "taxable", "requestId", id(), "shipmentIds", List.of(plain.path("shipmentId").asText(), coded.path("shipmentId").asText())), 200);
        Map<String, JsonNode> byShipment = new HashMap<>();
        invoice.path("lines").forEach(one -> byShipment.put(one.path("shipmentNumber").asText(), one));
        assertThat(byShipment.get(plain.path("shipmentNumber").asText()).path("customerItemCode").isNull()).isTrue();
        assertThat(byShipment.get(coded.path("shipmentNumber").asText()).path("customerItemCode").asText()).isEqualTo("B-100");
        assertThat(byShipment.get(coded.path("shipmentNumber").asText()).path("customerItemName").asText()).isEqualTo("Loaf");
        assertThat(send(get("/sales-shipments/" + coded.path("shipmentId").asText()), null, 200).path("lines").get(0)
            .path("customerItemCode").asText()).isEqualTo("B-100");
        assertThat(send(get("/sales-orders/" + orderId), null, 200).path("lines").get(0).path("customerItemCode").isNull()).isTrue();

        // A quote written now has it, and is found by it.
        JsonNode next = send(post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", DAY,
            "lines", List.of(Map.of("itemId", bread, "quantity", 1, "unitPrice", 1000), Map.of("itemId", cake, "quantity", 1, "unitPrice", 1))), 200);
        assertThat(next.path("lines").get(0).path("customerItemCode").asText()).isEqualTo("B-101");
        assertThat(next.path("lines").get(1).path("customerItemCode").isNull()).isTrue();
        assertThat(send(get("/sales-orders/search").param("projectId", project).param("q", "b-101"), null, 200).path("items")
            .findValuesAsText("orderNumber")).containsExactly(next.path("orderNumber").asText());
    }

    @Test
    void onlyAProjectsWritersChangeCodes() throws Exception {
        start();
        String codeId = send(post("/customer-item-codes"), code(bakery, bread, "B-100", null), 200).path("codeId").asText();
        String viewer = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", viewer, viewer + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)", id(), project, viewer,
            "viewer");
        assertThat(call(viewer, get("/customer-item-codes").param("projectId", project).param("partnerId", bakery), null, 200)).hasSize(1);
        call(viewer, post("/customer-item-codes"), code(bakery, cake, "C-7", null), 403);
        call(viewer, put("/customer-item-codes/" + codeId), Map.of("customerItemCode", "X", "expectedVersion", 0), 403);
        call(viewer, delete("/customer-item-codes/" + codeId), null, 403);
    }

    private void start() throws Exception {
        String tag = id().substring(0, 8);
        project = send(post("/projects"), Map.of("projectName", "Codes " + tag, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
        bread = item("CB-" + tag);
        cake = item("CC-" + tag);
        bakery = customer("Bakery");
    }

    private String item(String code) throws Exception {
        return send(post("/items"), Map.of("projectId", project, "itemCode", code, "itemName", code, "itemType", "finished_good",
            "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
    }

    private String customer(String name) throws Exception {
        return send(post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", true), 200).path("partnerId").asText();
    }

    private Map<String, Object> code(String partner, String item, String code, String name) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", partner, "itemId", item, "customerItemCode", code));
        body.put("customerItemName", name);
        return body;
    }

    private JsonNode ship(String orderId, String line, String stock) throws Exception {
        return send(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", DAY, "requestId", id(),
            "lines", List.of(Map.of("orderLineId", line, "inventoryId", stock, "quantity", 2))), 200);
    }

    private List<String> codesOf(String partner) throws Exception {
        return send(get("/customer-item-codes").param("projectId", project).param("partnerId", partner), null, 200)
            .findValuesAsText("customerItemCode");
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private JsonNode send(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        return call(DEMO_OWNER, request, body, expected);
    }

    private JsonNode call(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return mapper.readTree(response.getContentAsString()).path("data");
    }
}
