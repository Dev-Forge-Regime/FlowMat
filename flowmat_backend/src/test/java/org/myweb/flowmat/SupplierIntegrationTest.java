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

/** A project's supplier list and what it asks of purchase orders (docs/domain/purchasing.md PO18-PO21), in a project of its own. */
@AutoConfigureMockMvc
class SupplierIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void onceAProjectListsSuppliersItsOrdersNameAnActiveOne() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Suppliers " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String flour = item(project, "SU-FLOUR-" + tag);

        // Without a list, an order names any supplier, as before.
        JsonNode early = call(DEMO_OWNER, post("/purchase-orders"), order(project, "Anyone Ltd", flour), 200);

        // A supplier has a name of its own in the project and a lead time of whole days from 0 to 365.
        call(DEMO_OWNER, post("/suppliers"), supplier(project, " ", null), 400);
        call(DEMO_OWNER, post("/suppliers"), supplier(project, "Mill Co", "-1"), 400);
        call(DEMO_OWNER, post("/suppliers"), supplier(project, "Mill Co", "366"), 400);
        call(DEMO_OWNER, post("/suppliers"), supplier(project, "Mill Co", "2.5"), 400);
        JsonNode mill = call(DEMO_OWNER, post("/suppliers"), supplier(project, " Mill Co ", "5"), 200);
        assertEquals("Mill Co", mill.path("supplierName").asText());
        assertEquals(5, mill.path("leadTimeDays").asInt());
        assertTrue(mill.path("contact").isNull(), mill.toString());
        assertTrue(mill.path("active").asBoolean());
        assertEquals(0, mill.path("version").asLong());
        call(DEMO_OWNER, post("/suppliers"), supplier(project, "mill co", null), 409);
        JsonNode salt = call(DEMO_OWNER, post("/suppliers"), supplier(project, "Salt Works", null), 200);
        assertTrue(salt.path("leadTimeDays").isNull(), salt.toString());

        // Now an order names a listed supplier, spelled as the list spells it.
        call(DEMO_OWNER, post("/purchase-orders"), order(project, "Anyone Ltd", flour), 400);
        JsonNode draft = call(DEMO_OWNER, post("/purchase-orders"), order(project, "  mill CO ", flour), 200);
        assertEquals("Mill Co", draft.path("supplierName").asText());
        String draftPath = "/purchase-orders/" + draft.path("purchaseOrderId").asText();
        // An order written before the list keeps its name but is not ordered from a supplier the list lacks.
        call(DEMO_OWNER, post("/purchase-orders/" + early.path("purchaseOrderId").asText() + "/order"), null, 400);
        assertEquals("Anyone Ltd", call(DEMO_OWNER, get("/purchase-orders/" + early.path("purchaseOrderId").asText()), null, 200)
            .path("supplierName").asText());

        // Switched off from the version the editor loaded; a stale version is refused.
        String millPath = "/suppliers/" + mill.path("supplierId").asText();
        JsonNode off = call(DEMO_OWNER, put(millPath), change("Mill Co", false, 0), 200);
        assertFalse(off.path("active").asBoolean());
        assertEquals(1, off.path("version").asLong());
        call(DEMO_OWNER, put(millPath), change("Mill Co", true, 0), 409);
        call(DEMO_OWNER, post(draftPath + "/order"), null, 409);
        call(DEMO_OWNER, post("/purchase-orders"), order(project, "Mill Co", flour), 409);

        // A rename cannot take another supplier's name; orders keep the name they were given.
        call(DEMO_OWNER, put(millPath), change("salt works", true, 1), 409);
        JsonNode renamed = call(DEMO_OWNER, put(millPath), change("Mill & Co", true, 1), 200);
        assertEquals(2, renamed.path("version").asLong());
        assertEquals("Mill Co", call(DEMO_OWNER, get(draftPath), null, 200).path("supplierName").asText());
        call(DEMO_OWNER, post(draftPath + "/order"), null, 400);
        JsonNode ordered = call(DEMO_OWNER, post("/purchase-orders"), order(project, "mill & co", flour), 200);
        assertEquals("ordered", call(DEMO_OWNER, post("/purchase-orders/" + ordered.path("purchaseOrderId").asText() + "/order"), null, 200)
            .path("status").asText());

        // Listed by name; members read the list, only writers change it, outsiders do neither.
        String viewer = member(project, "viewer");
        JsonNode listed = call(viewer, get("/suppliers").param("projectId", project), null, 200);
        List<String> names = new ArrayList<>();
        listed.forEach(one -> names.add(one.path("supplierName").asText()));
        assertEquals(List.of("Mill & Co", "Salt Works"), names);
        call(viewer, post("/suppliers"), supplier(project, "Viewer Co", null), 403);
        call(viewer, put(millPath), change("Mill & Co", false, 2), 403);
        call("unrelated-user", get("/suppliers").param("projectId", project), null, 403);
    }

    /**
     * A supplier is a partner with the supplier role (docs/architecture/adr/ADR-052-supplier-is-partner.md): what purchasing adds
     * is on the partner list, a partner marked a supplier is on the supplier list, the contact details are the partner's, and
     * switching a supplier off from purchasing leaves a partner that is also a customer a customer.
     */
    @Test
    void aSupplierIsAPartnerWithTheSupplierRole() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = call(DEMO_OWNER, post("/projects"), Map.of("projectName", "Supplier partners " + tag, "ownerId", DEMO_OWNER), 200)
            .path("projectId").asText();
        String flour = item(project, "SP-FLOUR-" + tag);

        JsonNode mill = call(DEMO_OWNER, post("/suppliers"), supplier(project, "Mill Co", "5"), 200);
        JsonNode millPartner = call(DEMO_OWNER, get("/partners/" + mill.path("supplierId").asText()), null, 200);
        assertEquals("Mill Co", millPartner.path("partnerName").asText());
        assertTrue(millPartner.path("supplier").asBoolean());
        assertFalse(millPartner.path("customer").asBoolean());

        // Contact details are kept on the partner and shown on the supplier list; purchasing does not take them any more.
        Map<String, Object> withContact = supplier(project, "Salt Works", null);
        withContact.put("contact", "Kim 010-1234");
        call(DEMO_OWNER, post("/suppliers"), withContact, 400);
        Map<String, Object> partnerChange = new HashMap<>();
        partnerChange.put("partnerName", "Mill Co");
        partnerChange.put("supplier", true);
        partnerChange.put("contactName", "Kim");
        partnerChange.put("phone", "010-1234-5678");
        partnerChange.put("expectedVersion", 0);
        call(DEMO_OWNER, put("/partners/" + mill.path("supplierId").asText()), partnerChange, 200);
        JsonNode listedMill = onlyNamed(call(DEMO_OWNER, get("/suppliers").param("projectId", project), null, 200), "Mill Co");
        assertEquals("Kim · 010-1234-5678", listedMill.path("contact").asText());
        assertEquals(5, listedMill.path("leadTimeDays").asInt());
        // The partner changed, so a supplier form opened before is stale.
        call(DEMO_OWNER, put("/suppliers/" + mill.path("supplierId").asText()), change("Mill Co", true, 0), 409);

        // A customer marked a supplier on the partner list is a supplier purchase orders may name, with no terms yet.
        JsonNode bakery = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Bakery",
            "customer", true, "supplier", true), 200);
        JsonNode listedBakery = onlyNamed(call(DEMO_OWNER, get("/suppliers").param("projectId", project), null, 200), "Bakery");
        assertTrue(listedBakery.path("active").asBoolean());
        assertTrue(listedBakery.path("leadTimeDays").isNull());
        assertEquals("Bakery", call(DEMO_OWNER, post("/purchase-orders"), order(project, "bakery", flour), 200).path("supplierName").asText());
        // Chosen as an item's usual supplier, it gets its terms.
        call(DEMO_OWNER, put("/supplier-items"), Map.of("projectId", project, "itemId", flour,
            "supplierId", bakery.path("partnerId").asText()), 200);

        // Switched off from purchasing: no more buying from it, but it stays a customer.
        String bakeryPath = "/suppliers/" + bakery.path("partnerId").asText();
        JsonNode off = call(DEMO_OWNER, put(bakeryPath), change("Bakery", false, listedBakery.path("version").asLong()), 200);
        assertFalse(off.path("active").asBoolean());
        JsonNode bakeryPartner = call(DEMO_OWNER, get("/partners/" + bakery.path("partnerId").asText()), null, 200);
        assertTrue(bakeryPartner.path("active").asBoolean());
        assertTrue(bakeryPartner.path("customer").asBoolean());
        assertFalse(bakeryPartner.path("supplier").asBoolean());
        call(DEMO_OWNER, post("/purchase-orders"), order(project, "Bakery", flour), 409);
        // Still on the supplier list, switched off, since purchasing keeps its terms.
        assertFalse(onlyNamed(call(DEMO_OWNER, get("/suppliers").param("projectId", project), null, 200), "Bakery").path("active").asBoolean());

        // Adding a supplier named like a customer makes that customer a supplier; adding it again is refused.
        JsonNode shop = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Corner Shop", "customer", true), 200);
        JsonNode shopSupplier = call(DEMO_OWNER, post("/suppliers"), supplier(project, "corner shop", "3"), 200);
        assertEquals(shop.path("partnerId").asText(), shopSupplier.path("supplierId").asText());
        assertEquals("Corner Shop", shopSupplier.path("supplierName").asText());
        call(DEMO_OWNER, post("/suppliers"), supplier(project, "Corner Shop", null), 409);
    }

    private static JsonNode onlyNamed(JsonNode list, String name) {
        List<JsonNode> found = new ArrayList<>();
        list.forEach(one -> {
            if (name.equals(one.path("supplierName").asText())) found.add(one);
        });
        assertEquals(1, found.size(), list.toString());
        return found.get(0);
    }

    private static Map<String, Object> supplier(String projectId, String name, String leadTimeDays) {
        Map<String, Object> body = new HashMap<>();
        body.put("projectId", projectId);
        body.put("supplierName", name);
        if (leadTimeDays != null) body.put("leadTimeDays", new BigDecimal(leadTimeDays));
        return body;
    }

    private static Map<String, Object> change(String name, boolean active, long expectedVersion) {
        Map<String, Object> body = new HashMap<>();
        body.put("supplierName", name);
        body.put("leadTimeDays", 5);
        body.put("active", active);
        body.put("expectedVersion", expectedVersion);
        return body;
    }

    private static Map<String, Object> order(String projectId, String supplier, String itemId) {
        return Map.of("projectId", projectId, "supplierName", supplier, "lines", List.of(Map.of("itemId", itemId, "quantity", 10)));
    }

    private String item(String projectId, String code) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", projectId, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", "material", "unitId", "unit_kg"), 200).path("itemId").asText();
    }

    /** A new member of a project. */
    private String member(String projectId, String role) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), projectId, id, role);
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
