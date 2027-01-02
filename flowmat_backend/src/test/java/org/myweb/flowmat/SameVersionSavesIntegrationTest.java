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
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Saves sent at the same moment from one version, each on its own connection: one is kept and the others are told (409), so nobody's
 * change is written over unseen. A record whose first save makes its row is saved the first time too.
 */
@AutoConfigureMockMvc
class SameVersionSavesIntegrationTest extends IntegrationTestSupport {
    private static final int SAVES = 6;
    private static final int ROUNDS = 4;
    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    private String project;

    enum Saved { COMPANY_DETAILS, SALES_PRICE, SUPPLIER, SUPPLIER_AND_PARTNER, EDITION }

    private record Save(String path, Map<String, Object> body) {
    }

    /** The saves of one round, all from the version it is read at now. */
    private interface Round {
        Save save(int number) throws Exception;
    }

    @ParameterizedTest
    @EnumSource(Saved.class)
    void ofSavesFromOneVersionOneIsKept(Saved what) throws Exception {
        project = ok(post("/projects"), Map.of("projectName", "Clash " + id(), "ownerId", DEMO_OWNER)).path("projectId").asText();
        String record = what == Saved.SALES_PRICE ? price() : what == Saved.SUPPLIER || what == Saved.SUPPLIER_AND_PARTNER ? supplier() : project;
        List<List<Integer>> answers = new ArrayList<>();
        for (int round = 0; round < ROUNDS; round++) {
            answers.add(together(round(what, record, round)));
        }
        assertThat(answers).as(answers.toString()).allSatisfy(one -> {
            assertThat(one).containsOnly(200, 409);
            assertThat(one).containsOnlyOnce(200);
        });
    }

    private Round round(Saved what, String id, int round) throws Exception {
        return switch (what) {
            case COMPANY_DETAILS -> {
                JsonNode now = ok(get("/billing-profiles/" + id), null);
                Object version = now.path("version").isNumber() ? now.path("version").asLong() : null;
                yield number -> new Save("/billing-profiles/" + id, with(Map.of("companyName", "Company " + round + number,
                    "businessNumber", "123-45-67891"), version));
            }
            case SALES_PRICE -> {
                long version = ok(get("/sales-prices").param("projectId", project), null).get(0).path("version").asLong();
                yield number -> new Save("/sales-prices/" + id, with(Map.of("unitPrice", 1000 + 10 * round + number), version));
            }
            case SUPPLIER -> {
                long version = listed("/suppliers", "supplierId", id).path("version").asLong();
                yield number -> new Save("/suppliers/" + id, with(Map.of("supplierName", "Mill", "note", "Note " + round + number), version));
            }
            // The supplier list and the partner screen change the same partner.
            case SUPPLIER_AND_PARTNER -> {
                long supplier = listed("/suppliers", "supplierId", id).path("version").asLong();
                long partner = listed("/partners", "partnerId", id).path("version").asLong();
                yield number -> number % 2 == 0
                    ? new Save("/suppliers/" + id, with(Map.of("supplierName", "Mill " + round + number, "note", "Wheat"), supplier))
                    : new Save("/partners/" + id, with(Map.of("partnerName", "Mill " + round + number, "customer", false, "supplier", true), partner));
            }
            case EDITION -> {
                long version = ok(get("/projects/" + id + "/edition"), null).path("version").asLong();
                yield number -> new Save("/projects/" + id + "/edition", with(Map.of("erp", true, "mes", number % 2 == 0, "flow", true), version));
            }
        };
    }

    private List<Integer> together(Round round) throws Exception {
        CyclicBarrier start = new CyclicBarrier(SAVES);
        List<Future<Integer>> sent = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(SAVES)) {
            for (int number = 0; number < SAVES; number++) {
                Save save = round.save(number);
                byte[] body = mapper.writeValueAsBytes(save.body());
                sent.add(pool.submit(() -> {
                    start.await(20, TimeUnit.SECONDS);
                    return mvc.perform(signed(put(save.path())).contentType(MediaType.APPLICATION_JSON).content(body)).andReturn()
                        .getResponse().getStatus();
                }));
            }
            List<Integer> answers = new ArrayList<>();
            for (Future<Integer> one : sent) {
                answers.add(one.get(60, TimeUnit.SECONDS));
            }
            return answers;
        }
    }

    private static Map<String, Object> with(Map<String, Object> fields, Object version) {
        Map<String, Object> body = new HashMap<>(fields);
        body.put("expectedVersion", version);
        return body;
    }

    private String price() throws Exception {
        String bakery = ok(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery", "customer", true)).path("partnerId").asText();
        String bread = ok(post("/items"), Map.of("projectId", project, "itemCode", "SV-" + id().substring(0, 8), "itemName", "bread",
            "itemType", "finished_good", "unitId", "unit_ea")).path("itemId").asText();
        return ok(post("/sales-prices"), Map.of("projectId", project, "partnerId", bakery, "itemId", bread, "unitPrice", 900))
            .path("priceId").asText();
    }

    /** A supplier with terms already. */
    private String supplier() throws Exception {
        return ok(post("/suppliers"), Map.of("projectId", project, "supplierName", "Mill", "note", "Wheat")).path("supplierId").asText();
    }

    private JsonNode listed(String path, String key, String id) throws Exception {
        return ok(get(path).param("projectId", project), null).valueStream().filter(one -> id.equals(one.path(key).asText())).findFirst()
            .orElseThrow();
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private MockHttpServletRequestBuilder signed(MockHttpServletRequestBuilder request) {
        return request.header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER));
    }

    private JsonNode ok(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsBytes(body));
        var response = mvc.perform(signed(request)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(200);
        return mapper.readTree(response.getContentAsString()).path("data");
    }
}
