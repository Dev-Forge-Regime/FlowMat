package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.time.LocalDate;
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
 * CRM-lite (docs/architecture/adr/ADR-060-crm-lite.md), in a project of its own: contacts at a partner, activities with next steps,
 * an opportunity through its stages, and the quote it led to, linked once and read back with its status.
 */
@AutoConfigureMockMvc
class CrmIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void anOpportunityGoesFromLeadToAQuoteAndIsWon() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "CRM " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String bakery = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true),
            200).path("partnerId").asText();
        String cafe = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Cafe " + tag, "customer", true),
            200).path("partnerId").asText();
        String mill = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Mill " + tag, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        String viewer = member(project);

        // Contacts: a bad e-mail is refused; a change from an old version is refused; switched off, not removed.
        call(DEMO_OWNER, post("/crm-contacts"), contact(project, bakery, "Kim", "kim-at-bakery", null), 400);
        JsonNode kim = call(DEMO_OWNER, post("/crm-contacts"), contact(project, bakery, "Kim", "kim@bakery.test", null), 200);
        String kimPath = "/crm-contacts/" + kim.path("contactId").asText();
        call(DEMO_OWNER, put(kimPath), contact(project, bakery, "Kim Minji", "kim@bakery.test", 3L), 409);
        JsonNode renamed = call(DEMO_OWNER, put(kimPath), contact(project, bakery, "Kim Minji", "kim@bakery.test", 0L), 200);
        assertEquals("Kim Minji", renamed.path("contactName").asText());
        call(viewer, post("/crm-contacts"), contact(project, bakery, "Lee", null, null), 403);

        // Opportunities: for customers only, numbered, lost needs a reason.
        call(DEMO_OWNER, post("/opportunities"), opportunity(project, mill, "Flour supply", null, "1000", null), 400);
        call(DEMO_OWNER, post("/opportunities"), opportunity(project, bakery, "Bread", null, "10.5", null), 400);
        JsonNode opp = call(DEMO_OWNER, post("/opportunities"), opportunity(project, bakery, "Weekly bread", null, "500000", null), 200);
        assertEquals("OPP-0001", opp.path("opportunityNumber").asText());
        assertEquals("lead", opp.path("stage").asText());
        String oppId = opp.path("opportunityId").asText();
        String oppPath = "/opportunities/" + oppId;
        call(DEMO_OWNER, put(oppPath), opportunity(project, bakery, "Weekly bread", "lost", "500000", 0L), 400);
        JsonNode qualified = call(DEMO_OWNER, put(oppPath), opportunity(project, bakery, "Weekly bread", "qualified", "480000", 0L), 200);
        assertEquals(1, qualified.path("version").asLong());

        // Activities: a contact at another partner is refused; a next step shows in the follow-ups until done.
        Map<String, Object> elsewhere = activity(project, cafe, kim.path("contactId").asText(), null, "Called");
        call(DEMO_OWNER, post("/crm-activities"), elsewhere, 400);
        Map<String, Object> call = activity(project, bakery, kim.path("contactId").asText(), oppId, "Asked for a price for 200 loaves a week");
        call.put("nextStep", "Send the quote");
        call.put("nextStepOn", LocalDate.now().plusDays(2).toString());
        JsonNode logged = call(DEMO_OWNER, post("/crm-activities"), call, 200);
        assertEquals("Kim Minji", logged.path("contactName").asText());
        assertEquals("OPP-0001", logged.path("opportunityNumber").asText());
        assertEquals(1, call(viewer, get("/crm-follow-ups").param("projectId", project), null, 200).size());
        call(DEMO_OWNER, post("/crm-activities"), activity(project, bakery, null, null, "Visited the shop"), 200);
        assertEquals(2, call(viewer, get("/crm-activities").param("projectId", project).param("partnerId", bakery), null, 200).size());
        assertEquals(1, call(viewer, get("/crm-activities").param("projectId", project).param("opportunityId", oppId), null, 200).size());

        // The quote it led to: another customer's is refused; the bakery's is linked once and moves it to proposal.
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "CRM-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea"), 200).path("itemId").asText();
        String cafeQuote = quote(project, cafe, bread);
        String bakeryQuote = quote(project, bakery, bread);
        call(DEMO_OWNER, post(oppPath + "/quote"), Map.of("salesOrderId", cafeQuote), 400);
        JsonNode linked = call(DEMO_OWNER, post(oppPath + "/quote"), Map.of("salesOrderId", bakeryQuote), 200);
        assertEquals("proposal", linked.path("stage").asText());
        assertEquals("quote", linked.path("orderStatus").asText());
        assertEquals(bakeryQuote, call(DEMO_OWNER, post(oppPath + "/quote"), Map.of("salesOrderId", bakeryQuote), 200).path("salesOrderId").asText());
        JsonNode second = call(DEMO_OWNER, post("/opportunities"), opportunity(project, bakery, "Cakes", null, null, null), 200);
        call(DEMO_OWNER, post("/opportunities/" + second.path("opportunityId").asText() + "/quote"), Map.of("salesOrderId", bakeryQuote), 409);
        call(DEMO_OWNER, put(oppPath), opportunity(project, cafe, "Weekly bread", "proposal", "480000", linked.path("version").asLong()), 409);

        // The quote is confirmed: the opportunity reads it so, and is closed as won.
        call(DEMO_OWNER, post("/sales-orders/" + bakeryQuote + "/confirm"), Map.of("expectedVersion", 0), 200);
        JsonNode now = call(viewer, get(oppPath), null, 200);
        assertEquals("confirmed", now.path("orderStatus").asText());
        JsonNode won = call(DEMO_OWNER, put(oppPath), opportunity(project, bakery, "Weekly bread", "won", "480000", now.path("version").asLong()), 200);
        assertEquals("won", won.path("stage").asText());
        assertTrue(won.path("lostReason").isNull());
        call(DEMO_OWNER, post("/crm-activities/" + logged.path("activityId").asText() + "/done"), null, 200);
        assertEquals(0, call(viewer, get("/crm-follow-ups").param("projectId", project), null, 200).size());
        assertFalse(call(viewer, get("/opportunities").param("projectId", project).param("stage", "won"), null, 200).isEmpty());
        call("unrelated-user", get("/opportunities").param("projectId", project), null, 403);
    }

    /**
     * The items a deal is for and how likely it is (ADR-060 decision 8): the lines' total is its expected amount, the weighted amount
     * is that × the probability, an item of another project is refused, a request without lines keeps them, and an empty list takes
     * them off so the amount is typed again.
     */
    @Test
    void anOpportunityKeepsItemLinesAndAProbability() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "CRM lines " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String other = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "CRM other " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String bakery = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true),
            200).path("partnerId").asText();
        String bread = item(project, "CRM-L-BREAD-" + tag);
        String cake = item(project, "CRM-L-CAKE-" + tag);
        String elsewhere = item(other, "CRM-L-OTHER-" + tag);

        Map<String, Object> foreign = opportunity(project, bakery, "Weekly bread", null, null, null);
        foreign.put("lines", List.of(line(bread, "200", "2400"), line(elsewhere, "1", "100")));
        call(DEMO_OWNER, post("/opportunities"), foreign, 400);
        Map<String, Object> wrongTotal = opportunity(project, bakery, "Weekly bread", null, "1000", null);
        wrongTotal.put("lines", List.of(line(bread, "200", "2400")));
        call(DEMO_OWNER, post("/opportunities"), wrongTotal, 400);
        Map<String, Object> unlikely = opportunity(project, bakery, "Weekly bread", null, null, null);
        unlikely.put("probability", 101);
        call(DEMO_OWNER, post("/opportunities"), unlikely, 400);
        assertEquals(0, jdbc.queryForObject("select count(*) from opportunity where project_id = ?", Integer.class, project));

        Map<String, Object> body = opportunity(project, bakery, "Weekly bread", null, null, null);
        body.put("probability", 40);
        body.put("lines", List.of(line(bread, "200", "2400"), line(cake, "2.5", "10000.25")));
        JsonNode opp = call(DEMO_OWNER, post("/opportunities"), body, 200);
        assertEquals(0, new BigDecimal("505001").compareTo(opp.path("expectedAmount").decimalValue()));
        assertEquals(40, opp.path("probability").asInt());
        assertEquals(0, new BigDecimal("202000").compareTo(opp.path("weightedAmount").decimalValue()));
        assertEquals(2, opp.path("lines").size());
        assertEquals("CRM-L-CAKE-" + tag, opp.path("lines").get(1).path("itemCode").asText());
        assertEquals(0, new BigDecimal("25000.625").compareTo(opp.path("lines").get(1).path("lineValue").decimalValue()));
        String oppPath = "/opportunities/" + opp.path("opportunityId").asText();

        // A stage change that leaves the lines out keeps them, and its amount is still their total.
        Map<String, Object> qualified = opportunity(project, bakery, "Weekly bread", "qualified", "505001", 0L);
        qualified.put("probability", 60);
        JsonNode kept = call(DEMO_OWNER, put(oppPath), qualified, 200);
        assertEquals(2, kept.path("lines").size());
        assertEquals(0, new BigDecimal("303000").compareTo(kept.path("weightedAmount").decimalValue()));
        Map<String, Object> moved = opportunity(project, bakery, "Weekly bread", "qualified", null, 1L);
        moved.put("lines", List.of(line(elsewhere, "1", "100")));
        call(DEMO_OWNER, put(oppPath), moved, 400);
        assertEquals(2, call(DEMO_OWNER, get(oppPath), null, 200).path("lines").size());

        // The list carries the lines and the weighted amount; no probability means no weighted amount.
        JsonNode listed = call(DEMO_OWNER, get("/opportunities").param("projectId", project), null, 200);
        assertEquals(1, listed.size());
        assertEquals(bread, listed.get(0).path("lines").get(0).path("itemId").asText());
        Map<String, Object> cleared = opportunity(project, bakery, "Weekly bread", "qualified", "480000", 1L);
        cleared.put("lines", List.of());
        JsonNode none = call(DEMO_OWNER, put(oppPath), cleared, 200);
        assertEquals(0, none.path("lines").size());
        assertEquals(0, new BigDecimal("480000").compareTo(none.path("expectedAmount").decimalValue()));
        assertTrue(none.path("weightedAmount").isNull());
    }

    private String item(String project, String code) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", "finished_good", "unitId", "unit_ea"), 200).path("itemId").asText();
    }

    private static Map<String, Object> line(String item, String quantity, String unitPrice) {
        return Map.of("itemId", item, "quantity", new BigDecimal(quantity), "unitPrice", new BigDecimal(unitPrice));
    }

    private String quote(String project, String partner, String item) throws Exception {
        return call(DEMO_OWNER, post("/sales-orders"), Map.of("projectId", project, "partnerId", partner, "orderDate", LocalDate.now().toString(),
            "lines", List.of(Map.of("itemId", item, "quantity", 200, "unitPrice", new BigDecimal("2400")))), 200).path("salesOrderId").asText();
    }

    private static Map<String, Object> contact(String project, String partner, String name, String email, Long expectedVersion) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", partner, "contactName", name));
        body.put("email", email);
        body.put("jobTitle", "Buyer");
        body.put("expectedVersion", expectedVersion);
        return body;
    }

    private static Map<String, Object> opportunity(String project, String partner, String title, String stage, String amount, Long version) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", partner, "title", title));
        body.put("stage", stage);
        body.put("expectedAmount", amount == null ? null : new BigDecimal(amount));
        body.put("expectedVersion", version);
        return body;
    }

    private static Map<String, Object> activity(String project, String partner, String contact, String opportunity, String summary) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", partner, "kind", "call",
            "happenedOn", LocalDate.now().toString(), "summary", summary));
        body.put("contactId", contact);
        body.put("opportunityId", opportunity);
        return body;
    }

    private String member(String projectId) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), projectId, id, "viewer");
        return id;
    }

    private JsonNode call(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        String content = response.getContentAsString();
        JsonNode parsed = content.isBlank() ? mapper.createObjectNode() : mapper.readTree(content);
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
