package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * 입금자 이름 기억하기(docs/architecture/adr/ADR-093-bank-depositor-memory.md): 사람이 고른 짝은 다음 달에 골라 두고, 한 이름이
 * 두 거래처로 쓰였거나 거래처가 꺼졌으면 저절로 고르지 않으며, 잊을 수 있다.
 */
@AutoConfigureMockMvc
class BankDepositorMemoryIntegrationTest extends IntegrationTestSupport {
    private static final String NAME = "홍길동";

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ProjectCalendarQuery calendar;

    private String project;
    private String bakery;
    private String cafe;
    private LocalDate today;
    private int amount = 1000;

    @BeforeEach
    void customers() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        project = call(post("/projects"), Map.of("projectName", "Memory " + tag, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
        today = calendar.today(project);
        bakery = customer("Bakery " + tag);
        cafe = customer("Cafe " + tag);
    }

    @Test
    void aPickIsRememberedOnlyAfterItIsRecorded() throws Exception {
        // Checking remembers nothing.
        assertEquals("match", deposit(true, NAME, bakery).path("status").asText());
        assertEquals("unmatched", deposit(true, NAME, null).path("status").asText());

        assertEquals("recorded", deposit(false, NAME, bakery).path("status").asText());
        JsonNode next = deposit(true, NAME, null);
        assertEquals("match", next.path("status").asText());
        assertEquals(bakery, next.path("partnerId").asText());
        assertTrue(next.path("remembered").asBoolean());
        // The screen sends the pick back with every row; the same pairing stays one.
        deposit(false, NAME, bakery);
        assertEquals(1, memory().size());
        assertEquals(NAME, memory().get(0).path("depositor").asText());
    }

    @Test
    void aNameUsedForTwoCustomersIsOnlyOfferedAndCanBeForgotten() throws Exception {
        deposit(false, NAME, bakery);
        deposit(false, NAME, cafe);
        JsonNode both = deposit(true, NAME, null);
        assertEquals("ambiguous", both.path("status").asText());
        assertTrue(both.path("partnerId").isNull());
        assertFalse(both.path("remembered").asBoolean());
        assertEquals(2, both.path("candidates").size());

        String stale = null;
        for (JsonNode one : memory()) {
            if (one.path("partnerId").asText().equals(bakery)) stale = one.path("memoryId").asText();
        }
        // Another project's id forgets nothing here.
        String other = call(post("/projects"), Map.of("projectName", "Other " + UUID.randomUUID(), "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        call(delete("/customer-payments/bank-import/depositors/" + stale).param("projectId", other), null, 200);
        assertEquals(2, memory().size());
        call(delete("/customer-payments/bank-import/depositors/" + stale).param("projectId", project), null, 200);
        call(delete("/customer-payments/bank-import/depositors/" + stale).param("projectId", project), null, 200);
        assertEquals(cafe, deposit(true, NAME, null).path("partnerId").asText());
    }

    @Test
    void aSwitchedOffCustomerIsNotPickedAndAViewerSeesNoNames() throws Exception {
        deposit(false, NAME, bakery);
        JsonNode partner = call(get("/partners/" + bakery), null, 200);
        Map<String, Object> off = new HashMap<>(Map.of("projectId", project, "partnerName", partner.path("partnerName").asText(),
            "customer", true, "active", false, "expectedVersion", partner.path("version").asLong()));
        call(put("/partners/" + bakery), off, 200);
        JsonNode row = deposit(true, NAME, null);
        assertEquals("unmatched", row.path("status").asText());
        assertFalse(memory().get(0).path("active").asBoolean());

        String viewer = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", viewer, viewer + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), project, viewer, "viewer");
        call(viewer, get("/customer-payments/bank-import/depositors").param("projectId", project), null, 403);
    }

    @Test
    void aNameThatMatchesOnItsOwnIsNotRememberedUntilSomeonePicksAnother() throws Exception {
        String bakeryName = call(get("/partners/" + bakery), null, 200).path("partnerName").asText();
        deposit(false, bakeryName, bakery);
        assertEquals(0, memory().size());
        // A person says this name's money is the cafe's: that wins over the name from then on.
        deposit(false, bakeryName, cafe);
        JsonNode next = deposit(true, bakeryName, null);
        assertEquals(cafe, next.path("partnerId").asText());
        assertTrue(next.path("remembered").asBoolean());
    }

    @Test
    void recordingWithNoChoiceNeverUsesTheMemory() throws Exception {
        deposit(false, NAME, bakery);
        // The screen's pick is what records; a row sent without one waits, whatever was remembered.
        assertEquals("unmatched", deposit(false, NAME, null).path("status").asText());
        // Nor does the name alone record against what a person said about it.
        String cafeName = call(get("/partners/" + cafe), null, 200).path("partnerName").asText();
        deposit(false, cafeName, bakery);
        assertEquals("unmatched", deposit(false, cafeName, null).path("status").asText());
    }

    @Test
    void aRememberedSuggestionIsRecordedOnlyWhenSentBack() throws Exception {
        deposit(false, NAME, bakery);
        JsonNode suggested = deposit(true, NAME, null);
        assertTrue(suggested.path("remembered").asBoolean());
        long before = payments();
        // Not confirmed, so sent without a customer: nothing is recorded.
        assertEquals("unmatched", deposit(false, NAME, null).path("status").asText());
        assertEquals(before, payments());
        assertEquals("recorded", deposit(false, NAME, suggested.path("partnerId").asText()).path("status").asText());
        assertEquals(before + 1, payments());
    }

    @Test
    void twoCustomersForOneNameAreNeverPickedByThemselves() throws Exception {
        // Two customers can bear the same name; a person tells them apart each time.
        String twin = "Twin " + UUID.randomUUID().toString().substring(0, 8);
        String first = customer(twin);
        String second = customer("(주)" + twin);
        assertEquals("ambiguous", deposit(true, twin, null).path("status").asText());
        deposit(false, twin, first);
        // Remembered now, as a suggestion that records nothing by itself.
        assertTrue(deposit(true, twin, null).path("remembered").asBoolean());
        long sofar = payments();
        assertEquals("ambiguous", deposit(false, twin, null).path("status").asText());
        assertEquals(sofar, payments());
        // Used for both: only candidates, checking or recording.
        deposit(false, twin, second);
        long before = payments();
        for (boolean dryRun : new boolean[] {true, false}) {
            JsonNode row = deposit(dryRun, twin, null);
            assertTrue(row.path("partnerId").isNull(), row.toString());
            assertEquals(2, row.path("candidates").size());
        }
        assertEquals(before, payments());
    }

    @Test
    void aPartialNameIsRecordedOnlyWhenSentBack() throws Exception {
        String whole = "Daehan " + UUID.randomUUID().toString().substring(0, 8);
        String trading = customer(whole + " Trading");
        JsonNode suggested = deposit(true, whole, null);
        assertEquals("match", suggested.path("status").asText());
        assertEquals(trading, suggested.path("partnerId").asText());
        assertTrue(suggested.path("needsConfirmation").asBoolean());
        assertFalse(suggested.path("remembered").asBoolean());

        long before = payments();
        JsonNode unconfirmed = deposit(false, whole, null);
        assertEquals("ambiguous", unconfirmed.path("status").asText());
        assertEquals(trading, unconfirmed.path("candidates").get(0).path("partnerId").asText());
        assertEquals(before, payments());
        assertEquals("recorded", deposit(false, whole, trading).path("status").asText());
        assertEquals(before + 1, payments());

        // The whole name needs no yes, checking or recording.
        String exact = whole + " Trading";
        assertFalse(deposit(true, exact, null).path("needsConfirmation").asBoolean());
        assertEquals("recorded", deposit(false, exact, null).path("status").asText());
    }

    private long payments() {
        return jdbc.queryForObject("select count(*) from customer_payment where project_id = ?", Long.class, project);
    }

    /** One deposit of a new amount, so it is never "already recorded". */
    private JsonNode deposit(boolean dryRun, String depositor, String partnerId) throws Exception {
        Map<String, Object> row = new HashMap<>(Map.of("receivedOn", today.toString(), "amount", String.valueOf(amount++),
            "depositor", depositor));
        if (partnerId != null) row.put("partnerId", partnerId);
        return call(post("/customer-payments/bank-import"), Map.of("projectId", project, "dryRun", dryRun, "rows", List.of(row)), 200)
            .path("rows").get(0);
    }

    private JsonNode memory() throws Exception {
        return call(get("/customer-payments/bank-import/depositors").param("projectId", project), null, 200);
    }

    private String customer(String name) throws Exception {
        return call(post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", true), 200).path("partnerId").asText();
    }

    private JsonNode call(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        return call(DEMO_OWNER, request, body, expected);
    }

    private JsonNode call(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
