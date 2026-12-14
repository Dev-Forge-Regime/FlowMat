package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
 * The software and data pack (docs/architecture/adr/ADR-083-domain-pack-format.md) in a project with ERP and MES off:
 * nodes made from its node types come with their ports, policy and executor, the revision pins the pack's version, and
 * the flow runs through its executors without any manufacturing record.
 */
@AutoConfigureMockMvc
class DomainPackIntegrationTest extends IntegrationTestSupport {
    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private JdbcTemplate jdbcTemplate;

    @Test
    void aFlowBuiltFromTheSoftwareDataPackPinsItsVersionAndRunsInAFlowOnlyProject() throws Exception {
        JsonNode packs = data(get("/domain-packs"), null);
        JsonNode pack = null;
        for (JsonNode candidate : packs) {
            if ("software-data".equals(candidate.path("packId").asText())) pack = candidate;
        }
        assertNotNull(pack, packs.toString());
        assertEquals("software-data", pack.path("packId").asText());
        assertEquals("0.1.0", pack.path("version").asText());
        assertEquals(List.of("read-batch", "check-batch", "store-dataset", "review"), ids(pack.path("nodeTypes")));

        String project = data(post("/projects"), Map.of("projectName", "Pack flow " + UUID.randomUUID(),
            "ownerId", DEMO_OWNER)).path("projectId").asText();
        data(put("/projects/" + project + "/edition"), Map.of("erp", false, "mes", false, "flow", true,
            "expectedVersion", 0));
        String workflow = data(post("/workflows"), Map.of("projectId", project, "workflowName", "Batch import"))
            .path("workflowId").asText();

        JsonNode read = node(workflow, "read-batch");
        JsonNode check = node(workflow, "check-batch");
        JsonNode store = node(workflow, "store-dataset");
        assertEquals("data.transform", check.path("executor").path("executorId").asText());
        assertEquals(1, check.path("executor").path("version").asInt());
        assertEquals(2, check.path("ports").size());
        assertEquals(60, data(get("/processes/" + id(check) + "/execution-policy"), null).path("timeoutSeconds").asInt());
        connect(workflow, read, check);
        connect(workflow, check, store);

        // Refused: a node type the pack does not have; nothing is made.
        int before = jdbcTemplate.queryForObject("select count(*) from process where workflow_id = ?", Integer.class, workflow);
        mockMvc.perform(auth(post("/workflows/" + workflow + "/pack-nodes")).contentType(MediaType.APPLICATION_JSON)
                .content(mapper.writeValueAsString(Map.of("packId", "software-data", "nodeTypeId", "compile-firmware"))))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.message").value("Pack software-data has no node type compile-firmware."));
        assertEquals(before, jdbcTemplate.queryForObject("select count(*) from process where workflow_id = ?", Integer.class,
            workflow));

        assertEquals(0, data(get("/workflows/" + workflow + "/validation"), null).path("errors").asInt());
        String revision = data(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();
        JsonNode snapshot = data(get("/workflows/" + workflow + "/revisions/" + revision), null).path("snapshot");
        JsonNode pinned = snapshot.path("domainPacks");
        assertEquals(1, pinned.size());
        assertEquals("software-data", pinned.get(0).path("packId").asText());
        assertEquals("0.1.0", pinned.get(0).path("version").asText());
        assertEquals(List.of(id(read), id(check), id(store)), processIds(pinned.get(0).path("nodes")));
        assertEquals(3, snapshot.path("nodeExecutors").size());

        String runId = data(post("/flow-runs/graph"), Map.of("workflowId", workflow, "workflowRevisionId", revision,
            "runType", "actual", "inputPayload", Map.of("attrs", Map.of("rows", 3, "source", "in.csv"))))
            .path("flowRunId").asText();
        for (int index = 0; index < 3; index++) {
            JsonNode step = steps(runId).get(index);
            JsonNode call = data(post("/flow-runs/" + runId + "/steps/" + step.path("stepId").asText() + "/executor-calls"),
                Map.of("requestId", UUID.randomUUID().toString()));
            assertEquals("SUCCEEDED", call.path("status").asText(), call.toString());
        }
        assertEquals(3, steps(runId).get(2).path("outputSnapshot").path("attrs").path("stored").asInt());
        assertEquals("finished", data(post("/flow-runs/" + runId + "/finish"), Map.of()).path("status").asText());

        List<String> manufacturing = new ArrayList<>();
        for (String table : List.of("item", "inventory", "inventory_transaction", "lot_master", "bom_header",
            "work_order", "production_run")) {
            Integer rows = jdbcTemplate.queryForObject("SELECT count(*) FROM " + table + " WHERE project_id = ?",
                Integer.class, project);
            if (rows != null && rows > 0) manufacturing.add(table + "=" + rows);
        }
        assertEquals(List.of(), manufacturing);
    }

    private JsonNode node(String workflow, String nodeTypeId) throws Exception {
        return data(post("/workflows/" + workflow + "/pack-nodes"), Map.of("packId", "software-data",
            "nodeTypeId", nodeTypeId));
    }

    private void connect(String workflow, JsonNode from, JsonNode to) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("workflowId", workflow, "fromProcessId", id(from),
            "toProcessId", id(to), "fromIoId", port(from, "output"), "toIoId", port(to, "input")));
        data(post("/process-connections"), body);
    }

    private static String port(JsonNode node, String direction) {
        for (JsonNode port : node.path("ports")) {
            if (direction.equals(port.path("direction").asText())) return port.path("processIoId").asText();
        }
        throw new AssertionError("No " + direction + " port on " + node);
    }

    private static String id(JsonNode node) {
        return node.path("process").path("processId").asText();
    }

    private static List<String> ids(JsonNode nodeTypes) {
        List<String> ids = new ArrayList<>();
        nodeTypes.forEach(type -> ids.add(type.path("nodeTypeId").asText()));
        return ids;
    }

    private static List<String> processIds(JsonNode nodes) {
        List<String> ids = new ArrayList<>();
        nodes.forEach(node -> ids.add(node.path("processId").asText()));
        return ids;
    }

    private JsonNode steps(String runId) throws Exception {
        return data(get("/flow-runs/" + runId + "/steps"), null);
    }

    private JsonNode data(MockHttpServletRequestBuilder request, Object body) throws Exception {
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(body));
        return mapper.readTree(mockMvc.perform(auth(request)).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString()).path("data");
    }

    private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request) {
        return request.header("Authorization", "Bearer " + jwtProvider.generateAccessToken(DEMO_OWNER));
    }
}
