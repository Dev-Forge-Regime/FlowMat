package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Customer prices from a quantity on, for a period (docs/architecture/adr/ADR-109-sales-price-tiers.md). */
@AutoConfigureMockMvc
class SalesPriceTierIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;
    private String bakery;
    private String bread;

    @BeforeEach
    void customerAndItem() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        project = ok(post("/projects"), Map.of("projectName", "Tiers " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        bread = ok(post("/items"), Map.of("projectId", project, "itemCode", "TI-BREAD-" + tag, "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea", "lotManageYn", "N")).path("itemId").asText();
        bakery = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true))
            .path("partnerId").asText();
    }

    @Test
    void aLineWithoutAPriceTakesTheOneForItsDateAndQuantity() throws Exception {
        ok(post("/sales-prices"), Map.of("projectId", project, "partnerId", bakery, "itemId", bread, "unitPrice", 1000));
        ok(post("/sales-prices/tiers"), tier("10", "2041-01-01", "2041-12-31", "900"));
        ok(post("/sales-prices/tiers"), tier("100", "2041-03-01", "2041-03-31", "700"));
        ok(post("/sales-prices/tiers"), tier("0", "2041-06-01", "2041-06-30", "950"));

        // Below every row: the price with neither. From 10 in the period, on its first and last day. The highest minimum wins.
        assertDecimal("1000", priceOf("2041-02-01", "9.9999", null));
        assertDecimal("900", priceOf("2041-01-01", "10", null));
        assertDecimal("900", priceOf("2041-12-31", "99", null));
        assertDecimal("700", priceOf("2041-03-15", "100", null));
        assertDecimal("900", priceOf("2041-04-01", "100", null));
        assertDecimal("950", priceOf("2041-06-15", "1", null));
        assertDecimal("900", priceOf("2041-06-15", "10", null));
        assertDecimal("1000", priceOf("2042-01-01", "100", null));
        // A price that was typed stays.
        assertDecimal("1234", priceOf("2041-03-15", "100", "1234"));

        // A quote keeps its price when the list changes, until it is sent again without one.
        JsonNode quote = quote("2041-03-15", "100", null);
        JsonNode rows = ok(get("/sales-prices/tiers").param("projectId", project).param("partnerId", bakery), null);
        assertEquals(3, rows.size());
        rows.forEach(row -> {
            try {
                ok(delete("/sales-prices/tiers/" + row.path("tierId").asText()), null);
            } catch (Exception failed) {
                throw new IllegalStateException(failed);
            }
        });
        String path = "/sales-orders/" + quote.path("salesOrderId").asText();
        assertDecimal("700", ok(get(path), null).path("lines").get(0).path("unitPrice"));
        assertDecimal("700", ok(post(path + "/confirm"), Map.of("expectedVersion", 0)).path("lines").get(0).path("unitPrice"));
    }

    @Test
    void withNothingListedALineStillNeedsAPrice() throws Exception {
        String missing = call(post("/sales-orders"), order("2041-03-15", "5", null), 400).asText();
        assertTrue(missing.contains("unitPrice is required"), missing);
        // A row that does not apply yet is nothing listed.
        ok(post("/sales-prices/tiers"), tier("10", "2041-01-01", null, "900"));
        call(post("/sales-orders"), order("2041-03-15", "5", null), 400);
        call(post("/sales-orders"), order("2040-12-31", "50", null), 400);
        assertDecimal("900", priceOf("2099-01-01", "10", null));
    }

    @Test
    void rowsOfOneQuantityDoNotOverlap() throws Exception {
        JsonNode first = ok(post("/sales-prices/tiers"), tier("10", "2041-03-01", "2041-03-31", "900"));
        call(post("/sales-prices/tiers"), tier("10", "2041-03-31", "2041-04-30", "800"), 409);
        call(post("/sales-prices/tiers"), tier("10.0000", "2041-01-01", null, "800"), 409);
        call(post("/sales-prices/tiers"), tier("10", "2041-03-10", "2041-03-20", "800"), 409);
        JsonNode next = ok(post("/sales-prices/tiers"), tier("10", "2041-04-01", null, "800"));
        // Another quantity may hold on the same days.
        ok(post("/sales-prices/tiers"), tier("20", "2041-03-01", "2041-03-31", "850"));

        // Changing into an overlap is refused too; a row does not overlap itself.
        Map<String, Object> change = tier("10", "2041-03-01", "2041-04-01", "900");
        change.put("expectedVersion", 0);
        call(put("/sales-prices/tiers/" + first.path("tierId").asText()), change, 409);
        change.put("validTo", "2041-03-15");
        assertEquals(1, ok(put("/sales-prices/tiers/" + first.path("tierId").asText()), change).path("version").asInt());
        call(put("/sales-prices/tiers/" + first.path("tierId").asText()), change, 409);

        // Wrong input.
        call(post("/sales-prices/tiers"), tier(null, "2041-05-01", null, "1"), 400);
        call(post("/sales-prices/tiers"), tier("-1", "2041-05-01", null, "1"), 400);
        call(post("/sales-prices/tiers"), tier("1.00001", "2041-05-01", null, "1"), 400);
        call(post("/sales-prices/tiers"), tier("1", null, null, "1"), 400);
        call(post("/sales-prices/tiers"), tier("1", "2041-05-02", "2041-05-01", "1"), 400);
        call(post("/sales-prices/tiers"), tier("1", "2041-05-01", null, "-1"), 400);
        call(post("/sales-prices/tiers"), tier("1", "+10000-01-01", null, "1"), 400);
        assertEquals("2041-04-01", next.path("validFrom").asText());
    }

    @Test
    void twoAtOnceLeaveOneRow() throws Exception {
        List<CompletableFuture<Integer>> both = new ArrayList<>();
        for (String from : new String[] {"2041-03-01", "2041-03-02"}) {
            both.add(CompletableFuture.supplyAsync(() -> {
                try {
                    return status(DEMO_OWNER, post("/sales-prices/tiers"), tier("10", from, null, "900"));
                } catch (Exception failed) {
                    throw new IllegalStateException(failed);
                }
            }));
        }
        assertEquals(List.of(200, 409), both.stream().map(CompletableFuture::join).sorted().toList());

        // Two changes from the same version: the later one is refused, not written over the first.
        String tierId = ok(get("/sales-prices/tiers").param("projectId", project), null).get(0).path("tierId").asText();
        List<CompletableFuture<Integer>> changes = new ArrayList<>();
        for (String price : new String[] {"800", "700"}) {
            Map<String, Object> change = tier("10", "2041-03-01", null, price);
            change.put("expectedVersion", 0);
            changes.add(CompletableFuture.supplyAsync(() -> {
                try {
                    return status(DEMO_OWNER, put("/sales-prices/tiers/" + tierId), change);
                } catch (Exception failed) {
                    throw new IllegalStateException(failed);
                }
            }));
        }
        assertEquals(List.of(200, 409), changes.stream().map(CompletableFuture::join).sorted().toList());
    }

    @Test
    void aViewerReadsAndDoesNotWrite() throws Exception {
        String tierId = ok(post("/sales-prices/tiers"), tier("10", "2041-03-01", null, "900")).path("tierId").asText();
        String viewer = ProjectSweepIds.user(jdbc, UUID.randomUUID().toString());
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)",
            UUID.randomUUID().toString(), project, viewer, "viewer");
        assertEquals(200, status(viewer, get("/sales-prices/tiers").param("projectId", project), null));
        assertEquals(403, status(viewer, post("/sales-prices/tiers"), tier("20", "2041-03-01", null, "800")));
        assertEquals(403, status(viewer, delete("/sales-prices/tiers/" + tierId), null));
        String stranger = ProjectSweepIds.user(jdbc, UUID.randomUUID().toString());
        assertEquals(403, status(stranger, get("/sales-prices/tiers").param("projectId", project), null));
    }

    private Map<String, Object> tier(String minimum, String from, String to, String price) {
        Map<String, Object> body = new HashMap<>(Map.of("projectId", project, "partnerId", bakery, "itemId", bread));
        body.put("minQuantity", minimum == null ? null : new BigDecimal(minimum));
        body.put("validFrom", from);
        body.put("validTo", to);
        body.put("unitPrice", new BigDecimal(price));
        return body;
    }

    private Map<String, Object> order(String date, String quantity, String price) {
        Map<String, Object> line = new HashMap<>(Map.of("itemId", bread, "quantity", new BigDecimal(quantity)));
        line.put("unitPrice", price == null ? null : new BigDecimal(price));
        return Map.of("projectId", project, "partnerId", bakery, "orderDate", LocalDate.parse(date).toString(), "lines", List.of(line));
    }

    private JsonNode quote(String date, String quantity, String price) throws Exception {
        return ok(post("/sales-orders"), order(date, quantity, price));
    }

    private JsonNode priceOf(String date, String quantity, String typed) throws Exception {
        return quote(date, quantity, typed).path("lines").get(0).path("unitPrice");
    }

    private static void assertDecimal(String expected, JsonNode actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual.decimalValue()), actual.toString());
    }

    private int status(String user, MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        return mvc.perform(request).andReturn().getResponse().getStatus();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return call(request, body, 200);
    }

    private JsonNode call(MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString());
        assertEquals(expected, response.getStatus(), parsed.path("message").asText());
        return expected == 200 ? parsed.path("data") : parsed.path("message");
    }
}
