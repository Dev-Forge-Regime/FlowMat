package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.util.HashMap;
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
 * Customer price lists (docs/architecture/adr/ADR-072-customer-prices.md), in a project of its own: one price per customer and
 * item, for an active customer and item, changed from the version loaded, removed, and kept to the project's writers.
 */
@AutoConfigureMockMvc
class SalesPriceIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void aCustomerHasOnePricePerItemChangedFromItsVersion() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Prices " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String bread = call(DEMO_OWNER, post("/items"), Map.of("projectId", project, "itemCode", "PR-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N"), 200).path("itemId").asText();
        String bakery = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag,
            "customer", true), 200).path("partnerId").asText();
        String mill = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Mill " + tag,
            "customer", false, "supplier", true), 200).path("partnerId").asText();

        // Refused: a supplier, a missing or wrong price, a viewer.
        call(DEMO_OWNER, post("/sales-prices"), price(project, mill, bread, "900"), 400);
        call(DEMO_OWNER, post("/sales-prices"), price(project, bakery, bread, null), 400);
        call(DEMO_OWNER, post("/sales-prices"), price(project, bakery, bread, "-1"), 400);
        call(DEMO_OWNER, post("/sales-prices"), price(project, bakery, bread, "1.23456"), 400);
        call(member(project), post("/sales-prices"), price(project, bakery, bread, "900"), 403);

        // One price for the pair; a second is refused.
        JsonNode added = call(DEMO_OWNER, post("/sales-prices"), price(project, bakery, bread, "900.5"), 200);
        assertDecimal("900.5", added.path("unitPrice"));
        assertEquals("PR-BREAD-" + tag, added.path("itemCode").asText());
        call(DEMO_OWNER, post("/sales-prices"), price(project, bakery, bread, "800"), 409);
        JsonNode listed = call(DEMO_OWNER, get("/sales-prices").param("projectId", project).param("partnerId", bakery), null, 200);
        assertEquals(1, listed.size());
        assertEquals(0, call(DEMO_OWNER, get("/sales-prices").param("projectId", project).param("partnerId", mill), null, 200).size());

        // Changed from the version loaded; an old version is refused.
        String path = "/sales-prices/" + added.path("priceId").asText();
        Map<String, Object> change = new HashMap<>(Map.of("unitPrice", new BigDecimal("850"), "note", "Yearly deal", "expectedVersion", 0));
        JsonNode changed = call(DEMO_OWNER, put(path), change, 200);
        assertDecimal("850", changed.path("unitPrice"));
        assertEquals(1, changed.path("version").asLong());
        call(DEMO_OWNER, put(path), change, 409);

        // Removed; gone after.
        call(member(project), delete(path), null, 403);
        call(DEMO_OWNER, delete(path), null, 200);
        call(DEMO_OWNER, delete(path), null, 404);
        assertEquals(0, call(DEMO_OWNER, get("/sales-prices").param("projectId", project), null, 200).size());
    }

    private static Map<String, Object> price(String project, String partner, String item, String unitPrice) {
        Map<String, Object> body = new HashMap<>();
        body.put("projectId", project);
        body.put("partnerId", partner);
        body.put("itemId", item);
        body.put("unitPrice", unitPrice == null ? null : new BigDecimal(unitPrice));
        return body;
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
    }

    /** A new viewer of a project. */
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
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return parsed.path("data");
    }
}
