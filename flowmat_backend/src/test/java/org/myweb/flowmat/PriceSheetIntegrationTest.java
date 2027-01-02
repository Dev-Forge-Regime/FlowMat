package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Customer prices, customers' item codes and usual suppliers from a sheet (docs/architecture/adr/ADR-127-price-sheets.md): looked at
 * before saving, a blank leaves a value, nothing is removed, what somebody changed meanwhile is not written over, and the values
 * there are, sent back, change nothing.
 */
@AutoConfigureMockMvc
class PriceSheetIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private final String tag = UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    private String project;
    private String bread;
    private String bakery;
    private String mill;

    @BeforeEach
    void aProject() throws Exception {
        project = ok(post("/projects"), Map.of("projectName", "Sheets " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        bread = item("BR-1", "Bread");
        item("CK-1", "Cake");
        item("TWIN", "Twin one");
        // Two items whose codes differ only in their letters' case, which the table allows.
        jdbc.update("update item set item_code = 'twin' where item_id = ?", item("TWIN-2", "Twin two"));
        ok(put("/items/" + item("OFF-1", "Off")), Map.of("projectId", project, "itemStatus", "inactive"));
        bakery = partner("Bakery", "C-1", true);
        mill = partner("Mill", "S-1", false);
        partner("Farm", "S-2", false);
    }

    @Test
    void pricesAreLookedAtThenSavedAndASecondSendingChangesNothing() throws Exception {
        ok(post("/sales-prices"), Map.of("projectId", project, "partnerId", bakery, "itemId", bread, "unitPrice", 1000, "note", "spring"));
        List<Map<String, Object>> sheet = List.of(
            row("partnerCode", "c-1", "itemCode", "br-1", "unitPrice", "1,200.50"),
            row("partnerName", "Bakery", "itemCode", "CK-1", "unitPrice", "0", "note", "sample"),
            row("partnerName", "Bakery", "itemCode", "TWIN", "itemName", "Twin two", "unitPrice", "5"),
            row("partnerName", "Bakery", "itemCode", "TWIN", "unitPrice", "5"),
            row("partnerName", "Bakery", "itemCode", "OFF-1", "unitPrice", "5"),
            row("partnerName", "Mill", "itemCode", "BR-1", "unitPrice", "5"),
            row("partnerName", "Nobody", "itemCode", "BR-1", "unitPrice", "5"),
            row("partnerName", "Bakery", "itemCode", "NO-1", "unitPrice", "5"),
            row("partnerName", "Bakery", "itemCode", "BR-1", "unitPrice", "9"),
            row("partnerName", "Bakery", "itemCode", "CK-1", "unitPrice", "1,20"));
        JsonNode look = ok(post("/sales-prices/sheet"), body(true, sheet));
        assertThat(outcomes(look)).containsExactly("changed", "added", "added", "refused", "refused", "refused", "refused", "refused", "refused",
            "refused");
        // The value now and the sheet's side by side; the blank note stays, so it is no change.
        assertThat(look.path("rows").get(0).path("changes")).hasSize(1);
        assertThat(look.path("rows").get(0).path("changes").get(0)).isEqualTo(mapper.readTree(
            "{\"field\":\"unitPrice\",\"now\":\"1000\",\"next\":\"1200.5\"}"));
        assertThat(look.path("rows").get(8).path("message").asText()).startsWith("Row 1 is for the same one");
        assertThat(prices()).hasSize(1);

        List<Map<String, Object>> looked = withVersions(sheet, look);
        JsonNode saved = ok(post("/sales-prices/sheet"), body(false, looked));
        assertThat(outcomes(saved)).isEqualTo(outcomes(look));
        assertThat(saved.path("added").asInt()).isEqualTo(2);
        JsonNode bread = price("BR-1");
        assertThat(bread.path("unitPrice").decimalValue()).isEqualByComparingTo("1200.5");
        assertThat(bread.path("note").asText()).isEqualTo("spring");
        assertThat(bread.path("version").asInt()).isEqualTo(1);

        // A lost answer sent again finds its own work done.
        assertThat(outcomes(ok(post("/sales-prices/sheet"), body(false, looked))).subList(0, 3)).containsOnly("same");
        // What is there, sent back as it is exported, changes nothing, and what the sheet leaves out is not removed.
        List<Map<String, Object>> exported = new ArrayList<>();
        for (JsonNode one : prices()) {
            exported.add(row("partnerCode", "C-1", "partnerName", "Bakery", "itemCode", one.path("itemCode").asText(), "itemName",
                one.path("itemName").asText(), "unitPrice", one.path("unitPrice").asText(), "note", one.path("note").asText("")));
        }
        assertThat(outcomes(ok(post("/sales-prices/sheet"), body(true, exported)))).hasSize(3).containsOnly("same");
        ok(post("/sales-prices/sheet"), body(false, exported.subList(0, 1)));
        assertThat(prices()).hasSize(3);
    }

    @Test
    void whatSomebodyChangedAfterTheLookIsNotWrittenOver() throws Exception {
        String id = ok(post("/sales-prices"), Map.of("projectId", project, "partnerId", bakery, "itemId", bread, "unitPrice", 1000))
            .path("priceId").asText();
        List<Map<String, Object>> sheet = List.of(row("partnerCode", "C-1", "itemCode", "BR-1", "unitPrice", "1100"),
            row("partnerCode", "C-1", "itemCode", "CK-1", "unitPrice", "700"));
        List<Map<String, Object>> looked = withVersions(sheet, ok(post("/sales-prices/sheet"), body(true, sheet)));
        ok(put("/sales-prices/" + id), Map.of("unitPrice", 1500, "expectedVersion", 0));
        ok(post("/sales-prices/sheet"), body(false, List.of(row("partnerCode", "C-1", "itemCode", "CK-1", "unitPrice", "650"))));

        JsonNode saved = ok(post("/sales-prices/sheet"), body(false, looked));
        assertThat(outcomes(saved)).containsExactly("refused", "refused");
        assertThat(saved.path("rows").get(0).path("message").asText()).contains("changed after the sheet was looked at");
        // What it is now is told beside the sheet's.
        assertThat(saved.path("rows").get(0).path("changes").get(0).path("now").asText()).isEqualTo("1500");
        assertThat(price("BR-1").path("unitPrice").decimalValue()).isEqualByComparingTo("1500");
        assertThat(price("CK-1").path("unitPrice").decimalValue()).isEqualByComparingTo("650");
    }

    @Test
    void customersCodesAreOneToAnItemAndTheLookSaysWhatSavingWould() throws Exception {
        ok(post("/customer-item-codes"), Map.of("projectId", project, "partnerId", bakery, "itemId", bread, "customerItemCode", "X-1",
            "customerItemName", "Loaf"));
        List<Map<String, Object>> sheet = List.of(
            // The bread gives X-1 up, so the cake can have it, and nobody else after.
            row("partnerCode", "C-1", "itemCode", "BR-1", "customerItemCode", "X-2"),
            row("partnerCode", "C-1", "itemCode", "CK-1", "customerItemCode", "x-1"),
            row("partnerCode", "C-1", "itemCode", "TWIN", "itemName", "Twin one", "customerItemCode", "X-1"),
            row("partnerCode", "C-1", "itemCode", "TWIN", "itemName", "Twin two", "customerItemCode", " "));
        JsonNode look = ok(post("/customer-item-codes/sheet"), body(true, sheet));
        assertThat(outcomes(look)).containsExactly("changed", "added", "refused", "refused");
        assertThat(look.path("rows").get(2).path("message").asText()).isEqualTo("The customer already uses X-1 for CK-1.");
        assertThat(outcomes(ok(post("/customer-item-codes/sheet"), body(false, withVersions(sheet, look))))).isEqualTo(outcomes(look));
        JsonNode all = ok(get("/customer-item-codes").param("projectId", project), null);
        assertThat(all.findValuesAsText("customerItemCode")).containsExactly("x-1", "X-2");
        // Its blank name stayed.
        assertThat(all.get(1).path("customerItemName").asText()).isEqualTo("Loaf");
    }

    @Test
    void anotherSupplierDoesNotTakeOverTheOldOnesCodeAndPrice() throws Exception {
        List<Map<String, Object>> first = List.of(row("itemCode", "BR-1", "partnerCode", "S-1", "supplierItemCode", "M-7", "unitPrice", "300"),
            row("itemCode", "CK-1", "unitPrice", "5"), row("itemCode", "CK-1", "partnerName", "Bakery"));
        JsonNode added = ok(post("/supplier-items/sheet"), body(false, first));
        assertThat(outcomes(added)).containsExactly("added", "refused", "refused");
        // Blank cells leave what there is.
        List<Map<String, Object>> price = List.of(row("itemCode", "BR-1", "unitPrice", "310"));
        JsonNode look = ok(post("/supplier-items/sheet"), body(true, price));
        assertThat(look.path("rows").get(0).path("changes")).hasSize(1);
        ok(post("/supplier-items/sheet"), body(false, withVersions(price, look)));
        JsonNode one = ok(get("/supplier-items").param("projectId", project), null).get(0);
        assertThat(one.path("supplierId").asText()).isEqualTo(mill);
        assertThat(one.path("supplierItemCode").asText()).isEqualTo("M-7");
        assertThat(one.path("unitPrice").decimalValue()).isEqualByComparingTo("310");

        List<Map<String, Object>> farm = List.of(row("itemCode", "BR-1", "partnerName", "Farm"));
        look = ok(post("/supplier-items/sheet"), body(true, farm));
        assertThat(look.path("rows").get(0).path("changes").findValuesAsText("field")).containsExactly("supplier", "supplierItemCode", "unitPrice");
        ok(post("/supplier-items/sheet"), body(false, withVersions(farm, look)));
        one = ok(get("/supplier-items").param("projectId", project), null).get(0);
        assertThat(one.path("supplierName").asText()).isEqualTo("Farm");
        assertThat(one.path("unitPrice").isNull()).isTrue();
        assertThat(one.path("supplierItemCode").isNull()).isTrue();
    }

    @Test
    void onlyWhoMayWriteAndOnlyASheetWithRows() throws Exception {
        for (String path : List.of("/sales-prices/sheet", "/customer-item-codes/sheet", "/supplier-items/sheet")) {
            send("unrelated-user", post(path), body(true, List.of(row("itemCode", "BR-1"))), 403);
            send(DEMO_OWNER, post(path), body(true, List.of()), 400);
            send(DEMO_OWNER, post(path), body(true, java.util.Collections.nCopies(1001, row("itemCode", "BR-1"))), 400);
        }
    }

    private static Map<String, Object> row(String... cells) {
        Map<String, Object> row = new HashMap<>();
        for (int at = 0; at < cells.length; at += 2) row.put(cells[at], cells[at + 1]);
        return row;
    }

    private Map<String, Object> body(boolean dryRun, List<Map<String, Object>> rows) {
        return Map.of("projectId", project, "dryRun", dryRun, "rows", rows);
    }

    private static List<Map<String, Object>> withVersions(List<Map<String, Object>> rows, JsonNode look) {
        List<Map<String, Object>> sent = new ArrayList<>();
        for (int at = 0; at < rows.size(); at++) {
            Map<String, Object> row = new HashMap<>(rows.get(at));
            JsonNode version = look.path("rows").get(at).path("version");
            row.put("version", version.isNull() ? null : version.asLong());
            sent.add(row);
        }
        return sent;
    }

    private static List<String> outcomes(JsonNode told) {
        return told.path("rows").findValuesAsText("outcome");
    }

    private JsonNode prices() throws Exception {
        return ok(get("/sales-prices").param("projectId", project), null);
    }

    private JsonNode price(String code) throws Exception {
        for (JsonNode one : prices()) if (code.equals(one.path("itemCode").asText())) return one;
        throw new AssertionError("No price for " + code);
    }

    private String item(String code, String name) throws Exception {
        return ok(post("/items"), Map.of("projectId", project, "itemCode", code, "itemName", name, "itemType", "finished_good", "unitId", "unit_kg"))
            .path("itemId").asText();
    }

    private String partner(String name, String code, boolean customer) throws Exception {
        return ok(post("/partners"), Map.of("projectId", project, "partnerName", name, "partnerCode", code, "customer", customer, "supplier", !customer))
            .path("partnerId").asText();
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        return send(DEMO_OWNER, request, body, 200);
    }

    private JsonNode send(String user, MockHttpServletRequestBuilder request, Object body, int expected) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        JsonNode parsed = mapper.readTree(response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
        assertThat(response.getStatus()).as(parsed.path("message").asText()).isEqualTo(expected);
        return parsed.path("data");
    }
}
