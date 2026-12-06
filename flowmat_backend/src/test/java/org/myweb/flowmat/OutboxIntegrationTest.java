package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.outbox.OutboxDispatcher;
import org.myweb.flowmat.global.outbox.OutboxHandler;
import org.myweb.flowmat.global.outbox.OutboxMessage;
import org.myweb.flowmat.global.outbox.OutboxWriter;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The outbox (docs/architecture/adr/ADR-080-outbox-events.md): a confirmed order writes its event with the confirm and plan
 * suggestions tell the confirmer what is left to plan, once however often it is delivered; a refused confirm writes nothing; a
 * failing consumer is tried again, given up on after five attempts and retried by hand; one aggregate's events go in order.
 */
@AutoConfigureMockMvc
class OutboxIntegrationTest extends IntegrationTestSupport {
    static final String FLAKY = "test.outbox.flaky";
    static final AtomicInteger FAILURES_LEFT = new AtomicInteger();
    static final List<String> RECEIVED = new ArrayList<>();

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;
    @Autowired private OutboxDispatcher dispatcher;
    @Autowired private OutboxWriter writer;
    @Autowired private TransactionTemplate transactions;

    /** A consumer that fails while FAILURES_LEFT is above 0 and keeps the versions it received. */
    @TestConfiguration
    static class Flaky {
        @Bean
        OutboxHandler flakyHandler() {
            return new OutboxHandler() {
                @Override public String consumer() {
                    return "test.flaky";
                }

                @Override public String eventType() {
                    return FLAKY;
                }

                @Override public void handle(OutboxMessage message) {
                    if (FAILURES_LEFT.getAndUpdate(left -> Math.max(0, left - 1)) > 0) {
                        throw new IllegalStateException("not yet");
                    }
                    synchronized (RECEIVED) {
                        RECEIVED.add(message.aggregateId() + "@" + message.aggregateVersion());
                    }
                }
            };
        }
    }

    @Test
    void aConfirmedOrderReachesPlanSuggestionsOnce() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(post("/projects"), Map.of("projectName", "Outbox " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        String bread = call(post("/items"), Map.of("projectId", project, "itemCode", "OB-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        call(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 3, "location", "A1"), 200);
        String bakery = call(post("/partners"), customer(project, "Bakery " + tag, null), 200).path("partnerId").asText();

        // Confirming writes one event with the order's lines, in the same transaction.
        String orderId = order(project, bakery, bread, 10, today);
        call(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0), 200);
        Map<String, Object> event = jdbc.queryForMap("select * from outbox_event where aggregate_id = ?", orderId);
        assertEquals("erp.sales.order.confirmed", event.get("event_type"));
        assertEquals("pending", event.get("status"));
        JsonNode payload = mapper.readTree(event.get("payload").toString());
        assertEquals(bread, payload.path("lines").get(0).path("itemId").asText());
        assertEquals(DEMO_OWNER, payload.path("confirmedBy").asText());

        // Delivered: the confirmer is told 7 are left to plan (3 in stock); delivering again tells no one more.
        drain();
        assertEquals("delivered", jdbc.queryForObject("select status from outbox_event where aggregate_id = ?", String.class, orderId));
        List<JsonNode> told = notices(orderId);
        assertEquals(1, told.size());
        assertTrue(told.get(0).path("body").asText().contains("bread 7"), told.get(0).toString());
        jdbc.update("update outbox_event set status = 'pending', next_attempt_at = now() where aggregate_id = ?", orderId);
        drain();
        assertEquals(1, notices(orderId).size());
        assertEquals(1, jdbc.queryForObject("select count(*) from outbox_delivery d join outbox_event e using (event_id) "
            + "where e.aggregate_id = ?", Integer.class, orderId));

        // A refused confirm (over the credit limit) writes no event.
        String small = call(post("/partners"), customer(project, "Small " + tag, BigDecimal.ONE), 200).path("partnerId").asText();
        String refused = order(project, small, bread, 1, today);
        call(post("/sales-orders/" + refused + "/confirm"), Map.of("expectedVersion", 0), 409);
        assertEquals(0, jdbc.queryForObject("select count(*) from outbox_event where aggregate_id = ?", Integer.class, refused));

        // With MES off the event is delivered but nobody is told.
        call(put("/projects/" + project + "/edition"), Map.of("erp", true, "mes", false, "flow", false, "expectedVersion", 0), 200);
        String erpOnly = order(project, bakery, bread, 10, today);
        call(post("/sales-orders/" + erpOnly + "/confirm"), Map.of("expectedVersion", 0), 200);
        drain();
        assertEquals("delivered", jdbc.queryForObject("select status from outbox_event where aggregate_id = ?", String.class, erpOnly));
        assertEquals(0, notices(erpOnly).size());
    }

    @Test
    void aFailingConsumerIsTriedAgainGivenUpOnAndRetried() {
        String aggregate = "flaky-" + UUID.randomUUID();
        FAILURES_LEFT.set(5);
        UUID id = write(aggregate, 1);
        for (int attempt = 1; attempt <= 5; attempt++) {
            dueNow(aggregate);
            dispatcher.dispatchDue();
            assertEquals(attempt, jdbc.queryForObject("select attempts from outbox_event where event_id = ?", Integer.class, id));
        }
        assertEquals("failed", jdbc.queryForObject("select status from outbox_event where event_id = ?", String.class, id));
        assertTrue(jdbc.queryForObject("select last_error from outbox_event where event_id = ?", String.class, id).contains("not yet"));

        // A failure waits before the next try: not due again right away.
        FAILURES_LEFT.set(1);
        String later = "flaky-" + UUID.randomUUID();
        UUID waiting = write(later, 1);
        dispatcher.dispatchDue();
        assertTrue(jdbc.queryForObject("select next_attempt_at > now() + interval '20 seconds' from outbox_event where event_id = ?",
            Boolean.class, waiting));

        // Retried by hand once fixed, it is delivered.
        dispatcher.retry(id);
        drain();
        assertEquals("delivered", jdbc.queryForObject("select status from outbox_event where event_id = ?", String.class, id));
    }

    @Test
    void oneAggregatesEventsGoInOrder() {
        String aggregate = "ordered-" + UUID.randomUUID();
        FAILURES_LEFT.set(1);
        write(aggregate, 1);
        write(aggregate, 2);
        // Version 1 fails; version 2 waits for it rather than going first.
        dispatcher.dispatchDue();
        assertEquals(0, jdbc.queryForObject("select attempts from outbox_event where aggregate_id = ? and aggregate_version = 2",
            Integer.class, aggregate));
        for (int round = 0; round < 3; round++) {
            dueNow(aggregate);
            dispatcher.dispatchDue();
        }
        synchronized (RECEIVED) {
            assertEquals(List.of(aggregate + "@1", aggregate + "@2"), RECEIVED.stream().filter(one -> one.startsWith(aggregate)).toList());
        }
    }

    private UUID write(String aggregate, long version) {
        return transactions.execute(status -> writer.append(FLAKY, 1, "test", null, null, aggregate, version, null,
            Map.of("n", version)));
    }

    private void dueNow(String aggregate) {
        jdbc.update("update outbox_event set next_attempt_at = now() where aggregate_id = ? and status = 'pending'", aggregate);
    }

    /** Delivers until nothing more is finished (other tests' events are delivered too). */
    private void drain() {
        for (int round = 0; round < 200 && dispatcher.dispatchDue() > 0; round++) {
            // keep going
        }
    }

    private List<JsonNode> notices(String orderId) throws Exception {
        List<JsonNode> found = new ArrayList<>();
        for (JsonNode one : call(get("/notifications"), null, 200)) {
            if ("order_plan".equals(one.path("type").asText()) && orderId.equals(one.path("refId").asText())) found.add(one);
        }
        return found;
    }

    private String order(String project, String partner, String item, int quantity, LocalDate on) throws Exception {
        return call(post("/sales-orders"), Map.of("projectId", project, "partnerId", partner, "orderDate", on.toString(),
            "lines", List.of(Map.of("itemId", item, "quantity", quantity, "unitPrice", 1000))), 200).path("salesOrderId").asText();
    }

    private static Map<String, Object> customer(String project, String name, BigDecimal creditLimit) {
        Map<String, Object> body = new HashMap<>();
        body.put("projectId", project);
        body.put("partnerName", name);
        body.put("customer", true);
        body.put("creditLimit", creditLimit);
        return body;
    }

    private JsonNode call(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
