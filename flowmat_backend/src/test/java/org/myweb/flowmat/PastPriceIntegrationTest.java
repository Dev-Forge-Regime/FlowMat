package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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
 * What a customer paid before (docs/architecture/adr/ADR-118-sales-reorder.md): orders that were confirmed, newest first, three for
 * an item, of that customer only, for whoever reads the project's orders.
 */
@AutoConfigureMockMvc
class PastPriceIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;
    private String project;
    private String bread;
    private String cake;

    @Test
    void onlyWhatWasAgreedCountsNewestFirst() throws Exception {
        start();
        String bakery = customer("Bakery");
        String other = customer("Cafe");
        confirmed(bakery, "2041-01-05", bread, 1000);
        // Written later for an earlier day: the order's date decides.
        confirmed(bakery, "2041-01-02", bread, 900);
        quote(bakery, "2041-02-01", bread, 1);
        JsonNode dropped = confirmed(bakery, "2041-02-02", bread, 2);
        send(post("/sales-orders/" + dropped.path("salesOrderId").asText() + "/cancel"), Map.of("expectedVersion", 1, "reason", "typo"));
        confirmed(other, "2041-02-03", bread, 3);
        assertThat(pricesOf(bakery, bread)).containsExactly("1000", "900");

        // A closed order's price was agreed too; the fourth newest is left out, and each item has its own three.
        JsonNode closed = confirmed(bakery, "2041-01-20", bread, 1100);
        send(post("/sales-orders/" + closed.path("salesOrderId").asText() + "/close"), Map.of("expectedVersion", 1, "reason", "enough"));
        confirmed(bakery, "2041-01-21", bread, 1200);
        confirmed(bakery, "2041-01-01", cake, 5000);
        assertThat(pricesOf(bakery, bread)).containsExactly("1200", "1100", "1000");
        assertThat(pricesOf(bakery, cake)).containsExactly("5000");
        assertThat(pricesOf(other, bread)).containsExactly("3");
    }

    @Test
    void askedOnlyByWhoReadsTheOrders() throws Exception {
        start();
        String bakery = customer("Bakery");
        confirmed(bakery, "2041-01-05", bread, 1000);
        assertThat(status(DEMO_OWNER, project, null)).isEqualTo(400);
        assertThat(status(DEMO_OWNER, null, bakery)).isEqualTo(400);
        assertThat(status(DEMO_OWNER, project, "nobody")).isEqualTo(404);
        String person = id();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", person, person + "@test.local", DEMO_OWNER);
        assertThat(status(person, project, bakery)).isIn(403, 404);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role) values(?,?,?,?)", id(), project, person,
            "viewer");
        assertThat(status(person, project, bakery)).isEqualTo(200);
    }

    private void start() throws Exception {
        String tag = id().substring(0, 8);
        project = send(post("/projects"), Map.of("projectName", "Past prices " + tag, "ownerId", DEMO_OWNER)).path("projectId").asText();
        bread = item("PB-" + tag);
        cake = item("PC-" + tag);
    }

    private String item(String code) throws Exception {
        return send(post("/items"), Map.of("projectId", project, "itemCode", code, "itemName", code, "itemType", "finished_good",
            "unitId", "unit_ea")).path("itemId").asText();
    }

    private String customer(String name) throws Exception {
        return send(post("/partners"), Map.of("projectId", project, "partnerName", name, "customer", true)).path("partnerId").asText();
    }

    private JsonNode quote(String customer, String day, String item, int price) throws Exception {
        return send(post("/sales-orders"), Map.of("projectId", project, "partnerId", customer, "orderDate", day,
            "lines", List.of(Map.of("itemId", item, "quantity", 2, "unitPrice", price))));
    }

    private JsonNode confirmed(String customer, String day, String item, int price) throws Exception {
        return send(post("/sales-orders/" + quote(customer, day, item, price).path("salesOrderId").asText() + "/confirm"),
            Map.of("expectedVersion", 0));
    }

    private List<String> pricesOf(String customer, String item) throws Exception {
        JsonNode found = send(get("/sales-orders/past-prices").param("projectId", project).param("partnerId", customer), null);
        return found.valueStream().filter(one -> item.equals(one.path("itemId").asText()))
            .map(one -> one.path("unitPrice").decimalValue().stripTrailingZeros().toPlainString()).toList();
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private int status(String user, String projectId, String partnerId) throws Exception {
        var request = get("/sales-orders/past-prices").header("Authorization", "Bearer " + jwt.generateAccessToken(user));
        if (projectId != null) request.param("projectId", projectId);
        if (partnerId != null) request.param("partnerId", partnerId);
        return mvc.perform(request).andReturn().getResponse().getStatus();
    }

    private JsonNode send(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(200);
        return mapper.readTree(response.getContentAsString()).path("data");
    }
}
