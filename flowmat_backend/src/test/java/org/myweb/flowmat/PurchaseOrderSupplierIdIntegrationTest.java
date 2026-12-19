package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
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
 * A purchase order points at its supplier by the partner's id (ERP-1, docs/domain/purchasing.md PO20a): a supplier renamed after an
 * order still finds that order's receipts for its purchase invoice, while the order, its receipt and the invoice line keep the name
 * the order was placed with; another project's supplier id is refused; the stock ledger does not move for any of it.
 */
@AutoConfigureMockMvc
class PurchaseOrderSupplierIdIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    @Test
    void aRenamedSupplierStillInvoicesItsEarlierReceipts() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = project("Supplier id " + tag);
        String millName = "Mill Co " + tag;
        JsonNode mill = call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", millName, "customer", false,
            "supplier", true), 200);
        String millId = mill.path("partnerId").asText();
        String flour = item(project, "SID-FLOUR-" + tag);

        // Made by id, and by name: both keep the supplier's id and its name as listed.
        JsonNode byId = order(project, Map.of("supplierId", millId), flour, "5");
        assertEquals(millId, byId.path("supplierId").asText());
        assertEquals(millName, byId.path("supplierName").asText());
        JsonNode byName = order(project, Map.of("supplierName", " mill co " + tag.toLowerCase() + " "), flour, "2");
        assertEquals(millId, byName.path("supplierId").asText());
        assertEquals(millName, byName.path("supplierName").asText());
        receive(byId, "5");
        receive(byName, "2");
        long ledgerRows = ledgerRows(project);
        BigDecimal ledgerSum = ledgerSum(project);

        // The partner is renamed: the earlier orders keep their name and their receipts are still the supplier's.
        Map<String, Object> rename = new HashMap<>(Map.of("partnerName", "Mill & Sons " + tag, "customer", false, "supplier", true,
            "active", true, "expectedVersion", mill.path("version").asLong()));
        call(DEMO_OWNER, put("/partners/" + millId), rename, 200);
        JsonNode reread = call(DEMO_OWNER, get("/purchase-orders/" + byId.path("purchaseOrderId").asText()), null, 200);
        assertEquals(millName, reread.path("supplierName").asText());
        assertEquals(millId, reread.path("supplierId").asText());
        JsonNode candidates = call(DEMO_OWNER, get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", millId),
            null, 200);
        assertEquals(2, candidates.size());

        // A purchase invoice is made from them.
        List<String> receipts = List.of(candidates.get(0).path("receiptId").asText(), candidates.get(1).path("receiptId").asText());
        JsonNode invoice = call(DEMO_OWNER, post("/purchase-invoices"), Map.of("projectId", project, "partnerId", millId,
            "receiptIds", receipts, "issueDate", LocalDate.now().toString(), "taxType", "taxable",
            "requestId", UUID.randomUUID().toString()), 200);
        assertEquals(2, invoice.path("lines").size());
        assertEquals(0, call(DEMO_OWNER, get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", millId),
            null, 200).size());

        // A new order names the supplier as it is called now; the stock ledger did not move for the rename or the invoice.
        assertEquals("Mill & Sons " + tag, order(project, Map.of("supplierId", millId), flour, "1").path("supplierName").asText());
        assertEquals(ledgerRows, ledgerRows(project));
        assertEquals(0, ledgerSum.compareTo(ledgerSum(project)));
    }

    @Test
    void anotherProjectsSupplierIdIsRefused() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        String project = project("Supplier id mine " + tag);
        String other = project("Supplier id theirs " + tag);
        call(DEMO_OWNER, post("/partners"), Map.of("projectId", project, "partnerName", "Mine " + tag, "customer", false,
            "supplier", true), 200);
        String theirs = call(DEMO_OWNER, post("/partners"), Map.of("projectId", other, "partnerName", "Theirs " + tag, "customer", false,
            "supplier", true), 200).path("partnerId").asText();
        String flour = item(project, "SID-X-" + tag);

        call(DEMO_OWNER, post("/purchase-orders"), draft(project, Map.of("supplierId", theirs), flour, "1"), 400);
        call(DEMO_OWNER, post("/purchase-orders"), draft(project, Map.of("supplierId", "no-such-partner"), flour, "1"), 400);
        // Not on a change to a draft either, even with a name of the project's own supplier.
        JsonNode mine = call(DEMO_OWNER, post("/purchase-orders"), draft(project, Map.of("supplierName", "Mine " + tag), flour, "1"), 200);
        Map<String, Object> change = draft(project, Map.of("supplierId", theirs, "supplierName", "Mine " + tag), flour, "1");
        change.remove("projectId");
        call(DEMO_OWNER, put("/purchase-orders/" + mine.path("purchaseOrderId").asText()), change, 400);
        assertEquals(1, jdbc.queryForObject("select count(*) from purchase_order where project_id = ?", Integer.class, project));
        assertEquals(0, jdbc.queryForObject("select count(*) from purchase_order where supplier_id = ?", Integer.class, theirs));
    }

    private String project(String name) throws Exception {
        return call(DEMO_OWNER, post("/projects"), Map.of("projectName", name, "ownerId", DEMO_OWNER), 200).path("projectId").asText();
    }

    private Map<String, Object> draft(String project, Map<String, String> supplier, String itemId, String quantity) {
        Map<String, Object> body = new HashMap<>(supplier);
        body.put("projectId", project);
        body.put("lines", List.of(Map.of("itemId", itemId, "quantity", new BigDecimal(quantity), "unitPrice", new BigDecimal("1000"))));
        return body;
    }

    private JsonNode order(String project, Map<String, String> supplier, String itemId, String quantity) throws Exception {
        JsonNode made = call(DEMO_OWNER, post("/purchase-orders"), draft(project, supplier, itemId, quantity), 200);
        return call(DEMO_OWNER, post("/purchase-orders/" + made.path("purchaseOrderId").asText() + "/order"), null, 200);
    }

    private void receive(JsonNode order, String quantity) throws Exception {
        call(DEMO_OWNER, post("/purchase-orders/" + order.path("purchaseOrderId").asText() + "/receipts"), Map.of("requestId",
            UUID.randomUUID().toString(), "lines", List.of(Map.of("lineId", order.path("lines").get(0).path("lineId").asText(),
                "quantity", new BigDecimal(quantity), "location", "RM"))), 200);
    }

    private long ledgerRows(String project) {
        return jdbc.queryForObject("select count(*) from inventory_transaction where project_id = ?", Long.class, project);
    }

    private BigDecimal ledgerSum(String project) {
        return jdbc.queryForObject("select coalesce(sum(quantity_delta),0) from inventory_transaction where project_id = ?",
            BigDecimal.class, project);
    }

    private String item(String projectId, String code) throws Exception {
        return call(DEMO_OWNER, post("/items"), Map.of("projectId", projectId, "itemCode", code, "itemName", code.toLowerCase(),
            "itemType", "raw_material", "unitId", "unit_kg"), 200).path("itemId").asText();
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
