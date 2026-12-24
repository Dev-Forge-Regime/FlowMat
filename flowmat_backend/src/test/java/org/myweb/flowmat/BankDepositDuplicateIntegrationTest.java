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
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** A deposit like a payment already there (ADR-073 decision 6), with made-up rows. */
@AutoConfigureMockMvc
class BankDepositDuplicateIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;

    @Test
    void aPaymentEnteredByHandIsPointedOutAndRecordedAgainOnlyWhenSaid() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = ok(post("/projects"), Map.of("projectName", "Twice " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        String bakery = ok(post("/partners"), Map.of("projectId", project, "partnerName", "예시빵집", "customer", true))
            .path("partnerId").asText();
        ok(post("/customer-payments"), Map.of("projectId", project, "partnerId", bakery, "receivedOn", "2041-09-05",
            "amount", new BigDecimal("5000"), "method", "cash", "requestId", UUID.randomUUID().toString()));
        // The same name twice on a day the books do not have: two deposits, neither taken for the other.
        List<Map<String, Object>> rows = new ArrayList<>(List.of(row("2041-09-05", "5,000"), row("2041-09-06", "900"),
            row("2041-09-06", "900")));
        JsonNode checked = send(project, true, rows);
        assertEquals("RCV-0001", checked.path("rows").get(0).path("duplicateOf").asText());
        assertTrue(checked.path("rows").get(1).path("duplicateOf").isNull());

        // A whole-name match is recorded without a customer sent, as before; the one like RCV-0001 is not.
        JsonNode done = send(project, false, rows);
        assertEquals(List.of("duplicate", "recorded", "recorded"), statuses(done));
        assertTrue(done.path("rows").get(0).path("message").asText().startsWith("RCV-0001 "), done.toString());
        rows.get(0).put("partnerId", bakery);
        assertEquals("duplicate", statuses(send(project, false, rows)).get(0));

        rows.get(0).put("allowDuplicate", true);
        assertEquals(List.of("recorded", "already", "already"), statuses(send(project, false, rows)));
        assertEquals(List.of("already", "already", "already"), statuses(send(project, false, rows)));
        assertEquals(4, ok(get("/customer-payments").param("projectId", project), null).size());
    }

    /** A row the screen held back (ADR-100) is not recorded even under a whole name, and the twin after it keeps its own id. */
    @Test
    void aHeldBackRowIsNotRecordedAndKeepsItsPlace() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = ok(post("/projects"), Map.of("projectName", "Back " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        ok(post("/partners"), Map.of("projectId", project, "partnerName", "예시빵집", "customer", true));
        List<Map<String, Object>> rows = new ArrayList<>(List.of(row("2041-09-06", "700"), row("2041-09-06", "700")));
        rows.get(0).put("skip", true);
        assertEquals(List.of("skipped", "recorded"), statuses(send(project, false, rows)));
        // Sent again without holding back: only the first is new.
        rows.get(0).put("skip", false);
        assertEquals(List.of("recorded", "already"), statuses(send(project, false, rows)));
    }

    private static Map<String, Object> row(String receivedOn, String amount) {
        return new HashMap<>(Map.of("receivedOn", receivedOn, "amount", amount, "depositor", "예시빵집"));
    }

    private JsonNode send(String project, boolean dryRun, List<Map<String, Object>> rows) throws Exception {
        return ok(post("/customer-payments/bank-import"), Map.of("projectId", project, "dryRun", dryRun, "rows", rows));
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
