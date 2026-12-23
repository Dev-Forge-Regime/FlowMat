package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * What a payee name on a bank statement was said to be (docs/architecture/adr/ADR-097-bank-payee-memory.md), with made-up
 * names: suggested for a person to confirm, never ticked by itself, apart from what is remembered for money received.
 */
@AutoConfigureMockMvc
class BankPayeeMemoryIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private int day = 0;

    private String project() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        return ok(post("/projects"), Map.of("projectName", "Payees " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
    }

    private String partner(String project, String name, boolean customer) throws Exception {
        return ok(post("/partners"), Map.of("projectId", project, "partnerName", name, "supplier", true, "customer", customer))
            .path("partnerId").asText();
    }

    /** One withdrawal on a day of its own, so no two look like the same payment. */
    private JsonNode send(String project, boolean dryRun, String payee, String partnerId, int onDay) throws Exception {
        Map<String, Object> row = new HashMap<>(Map.of("paidOn", "2041-10-" + (10 + onDay), "amount", "1000", "payee", payee));
        row.put("partnerId", partnerId);
        return ok(post("/supplier-payments/bank-import"), Map.of("projectId", project, "dryRun", dryRun, "rows", List.of(row)))
            .path("rows").get(0);
    }

    private JsonNode check(String project, String payee) throws Exception {
        return send(project, true, payee, null, ++day);
    }

    private void record(String project, String payee, String partnerId) throws Exception {
        assertEquals("recorded", send(project, false, payee, partnerId, ++day).path("status").asText());
    }

    private JsonNode payees(String project) throws Exception {
        return ok(get("/supplier-payments/bank-import/payees").param("projectId", project), null);
    }

    @Test
    void aPickedNameIsSuggestedAndNeverTickedByItself() throws Exception {
        String project = project();
        String mill = partner(project, "예시제분", false);
        String both = partner(project, "예시유통", true);

        // Only a recorded row is remembered: not a check, not a pick that is refused, not the supplier's own name.
        send(project, true, "홍길동", mill, ++day);
        send(project, false, "홍길동", "no-such-partner", ++day);
        record(project, "(주)예시제분", mill);
        assertEquals(0, payees(project).size());

        record(project, "홍길동", mill);
        JsonNode suggested = check(project, "홍 길동");
        assertEquals(mill, suggested.path("partnerId").asText());
        assertEquals(true, suggested.path("remembered").asBoolean());
        assertEquals(true, suggested.path("needsConfirmation").asBoolean());
        // Money received under the same name is remembered apart, though this partner is a customer too.
        record(project, "김예시", both);
        JsonNode deposit = ok(post("/customer-payments/bank-import"), Map.of("projectId", project, "dryRun", true,
            "rows", List.of(Map.of("receivedOn", "2041-10-01", "amount", "5000", "depositor", "김예시")))).path("rows").get(0);
        assertEquals("unmatched", deposit.path("status").asText());
        assertEquals(0, ok(get("/customer-payments/bank-import/depositors").param("projectId", project), null).size());

        // Another supplier for the same name: both are kept, and neither is suggested.
        record(project, "홍길동", both);
        JsonNode two = check(project, "홍길동");
        assertEquals("ambiguous", two.path("status").asText());
        assertEquals(2, two.path("candidates").size());

        // Forgetting one leaves the other; another project sees none of it and cannot forget it.
        String elsewhere = project();
        partner(elsewhere, "예시제분", false);
        assertEquals("unmatched", check(elsewhere, "홍길동").path("status").asText());
        assertEquals(0, payees(elsewhere).size());
        String memoryId = java.util.stream.StreamSupport.stream(payees(project).spliterator(), false)
            .filter(one -> one.path("partnerId").asText().equals(both) && one.path("payee").asText().equals("홍길동"))
            .findFirst().orElseThrow().path("memoryId").asText();
        ok(delete("/supplier-payments/bank-import/payees/" + memoryId).param("projectId", elsewhere), null);
        assertEquals(3, payees(project).size());
        ok(delete("/supplier-payments/bank-import/payees/" + memoryId).param("projectId", project), null);
        assertEquals(mill, check(project, "홍길동").path("partnerId").asText());
    }

    @Test
    void theWholeNameComesFirstAndASwitchedOffSupplierIsNotSuggested() throws Exception {
        String project = project();
        String mill = partner(project, "예시제분", false);
        String dairy = partner(project, "예시유업", false);

        // The statement's name is one supplier's, and a person says it was the other: told next time, not ticked.
        record(project, "예시제분", dairy);
        JsonNode whole = check(project, "예시제분");
        assertEquals(mill, whole.path("partnerId").asText());
        assertEquals(true, whole.path("needsConfirmation").asBoolean());
        assertEquals(false, whole.path("remembered").asBoolean());
        record(project, "예시제분", mill);
        assertEquals(false, check(project, "예시제분").path("needsConfirmation").asBoolean());

        record(project, "박예시", dairy);
        jdbc.update("update partner set active_yn = 'N' where partner_id = ?", dairy);
        assertEquals("unmatched", check(project, "박예시").path("status").asText());
    }

    @Test
    void onlyThoseWhoMayRecordSeeOrForget() throws Exception {
        String project = project();
        String viewer = ProjectSweepIds.user(jdbc, "payee-" + UUID.randomUUID().toString().substring(0, 8));
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role,member_status,invited_by,joined_at) "
            + "values (?,?,?,'viewer','active',?,now())", "pm-" + viewer, project, viewer, DEMO_OWNER);
        String bearer = "Bearer " + jwt.generateAccessToken(viewer);
        assertEquals(403, mvc.perform(get("/supplier-payments/bank-import/payees").param("projectId", project)
            .header("Authorization", bearer)).andReturn().getResponse().getStatus());
        assertEquals(403, mvc.perform(delete("/supplier-payments/bank-import/payees/none").param("projectId", project)
            .header("Authorization", bearer)).andReturn().getResponse().getStatus());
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
