package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Bank withdrawals as supplier payments (docs/architecture/adr/ADR-095-bank-withdrawals.md), with made-up rows: only what was
 * picked is recorded, once, a payment entered by hand is pointed out, and two people recording at once record it once.
 */
@AutoConfigureMockMvc
class BankWithdrawalImportIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;

    private record Setup(String project, String mill, String dairy, String bakeryOnly) {
    }

    private Setup setup() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = ok(post("/projects"), Map.of("projectName", "Withdrawals " + tag, "ownerId", DEMO_OWNER))
            .path("projectId").asText();
        return new Setup(project, partner(project, "(주)예시제분", true), partner(project, "예시유업", true),
            partner(project, "예시빵집", false));
    }

    private String partner(String project, String name, boolean supplier) throws Exception {
        return ok(post("/partners"), Map.of("projectId", project, "partnerName", name, "supplier", supplier, "customer", !supplier))
            .path("partnerId").asText();
    }

    @Test
    void onlyWhatWasPickedIsRecordedOnce() throws Exception {
        Setup s = setup();
        // Wages, a fee, a full name, part of a name, a customer's name, an unreadable date.
        List<Map<String, Object>> rows = new ArrayList<>(List.of(row("2041-09-01", "2,000,000", "급여", null),
            row("2041-09-02", "500", "이체수수료", null), row("2041.09.03 10:11", "33,000", "예시제분", null),
            row("2041-09-03", "11000", "유업", null), row("2041-09-03", "7000", "예시빵집", null), row("9월 3일", "7000", "예시유업", null)));
        JsonNode checked = send(s, true, rows);
        assertEquals(List.of("unmatched", "unmatched", "match", "match", "unmatched", "error"), statuses(checked));
        assertEquals(false, checked.path("rows").get(2).path("needsConfirmation").asBoolean());
        assertEquals(true, checked.path("rows").get(3).path("needsConfirmation").asBoolean());
        assertEquals(0, ok(get("/supplier-payments").param("projectId", s.project()), null).size());

        // Nothing picked, nothing recorded, although one name matches in full.
        JsonNode none = send(s, false, rows);
        assertEquals(0, none.path("recorded").asInt());
        assertEquals("skipped", statuses(none).get(2));

        rows.get(2).put("partnerId", s.mill());
        rows.get(3).put("partnerId", s.bakeryOnly());
        JsonNode done = send(s, false, rows);
        assertEquals(1, done.path("recorded").asInt(), done.toString());
        assertEquals("error", statuses(done).get(3));
        assertTrue(done.path("rows").get(3).path("message").asText().contains("active supplier"), done.toString());
        JsonNode payments = ok(get("/supplier-payments").param("projectId", s.project()), null);
        assertEquals(1, payments.size());
        assertEquals("bank_transfer", payments.get(0).path("method").asText());
        assertEquals(0, new BigDecimal("33000").compareTo(payments.get(0).path("unapplied").decimalValue()));

        JsonNode again = send(s, false, rows);
        assertEquals("already", statuses(again).get(2));
        assertEquals(1, ok(get("/supplier-payments").param("projectId", s.project()), null).size());
    }

    @Test
    void aPaymentEnteredByHandIsPointedOutAndTwinsAreTwo() throws Exception {
        Setup s = setup();
        ok(post("/supplier-payments"), Map.of("projectId", s.project(), "partnerId", s.mill(), "paidOn", "2041-09-05",
            "amount", new BigDecimal("5000"), "method", "bank_transfer", "requestId", UUID.randomUUID().toString()));
        List<Map<String, Object>> rows = new ArrayList<>(List.of(row("2041-09-05", "5,000", "예시제분", s.mill()),
            row("2041-09-06", "900", "예시유업", s.dairy()), row("2041-09-06", "900", "예시유업", s.dairy())));
        assertEquals("PAY-0001", send(s, true, rows).path("rows").get(0).path("duplicateOf").asText());

        JsonNode done = send(s, false, rows);
        assertEquals(List.of("duplicate", "recorded", "recorded"), statuses(done));
        assertTrue(done.path("rows").get(0).path("message").asText().startsWith("PAY-0001 "), done.toString());

        rows.get(0).put("allowDuplicate", true);
        assertEquals(List.of("recorded", "already", "already"), statuses(send(s, false, rows)));
        assertEquals(4, ok(get("/supplier-payments").param("projectId", s.project()), null).size());
    }

    @Test
    void twoRecordingAtOnceRecordItOnce() throws Exception {
        Setup s = setup();
        List<Map<String, Object>> rows = List.of(row("2041-09-07", "1200", "예시제분", s.mill()));
        CountDownLatch go = new CountDownLatch(1);
        List<CompletableFuture<String>> sent = java.util.stream.IntStream.range(0, 2).mapToObj(n -> CompletableFuture.supplyAsync(() -> {
            try {
                go.await();
                return statuses(send(s, false, rows)).get(0);
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        })).toList();
        go.countDown();
        assertEquals(List.of("already", "recorded"), sent.stream().map(CompletableFuture::join).sorted().toList());
        assertEquals(1, ok(get("/supplier-payments").param("projectId", s.project()), null).size());
    }

    private static Map<String, Object> row(String paidOn, String amount, String payee, String partnerId) {
        Map<String, Object> row = new HashMap<>(Map.of("paidOn", paidOn, "amount", amount, "payee", payee));
        row.put("partnerId", partnerId);
        return row;
    }

    private JsonNode send(Setup s, boolean dryRun, List<Map<String, Object>> rows) throws Exception {
        return ok(post("/supplier-payments/bank-import"), Map.of("projectId", s.project(), "dryRun", dryRun, "rows", rows));
    }

    private static List<String> statuses(JsonNode result) {
        List<String> found = new ArrayList<>();
        result.path("rows").forEach(one -> found.add(one.path("status").asText()));
        return found;
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(200, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
