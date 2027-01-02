package org.myweb.flowmat;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/**
 * What {@link ProjectIsolationSweepIntegrationTest} and {@link ProjectWriteIsolationSweepIntegrationTest} share: the
 * demo project's id for a path or parameter named like {@code workOrderId}, the users they sign in as and the rows the
 * demo seed lacks. The read sweep takes a row of any project but the outsider's, the write sweep one of the demo
 * project, so the project the row belongs to is a condition given here.
 */
final class ProjectSweepIds {

    /** Seeded by V2__seed_demo.sql. */
    static final String DEMO_ITEM = "itm_demo_mix_output";

    static final Pattern VARIABLE = Pattern.compile("\\{([A-Za-z0-9_]+)(?::[^}]*)?}");

    private final JdbcTemplate jdbc;
    private final String projectCondition;
    private final String project;
    private final Map<String, String> found = new LinkedHashMap<>();
    private final List<String[]> preferred = new ArrayList<>();

    /**
     * @param projectCondition {@code "= ?"} for rows of {@code project}, {@code "<> ?"} for rows of any other project
     */
    ProjectSweepIds(JdbcTemplate jdbc, String projectCondition, String project) {
        this.jdbc = jdbc;
        this.projectCondition = projectCondition;
        this.project = project;
    }

    /** Fills {@code name} with {@code value} in the paths that contain {@code pathPart}, before any other rule. */
    ProjectSweepIds prefer(String name, String pathPart, String value) {
        preferred.add(new String[] {name, pathPart, value});
        return this;
    }

    /**
     * A row for an id named like {@code workOrderId}: the table whose primary key is {@code work_order_id} (the path
     * decides between tables that share the name), or empty when there is no such table or row.
     */
    Optional<String> id(String name, String pattern) {
        for (String[] rule : preferred) {
            if (rule[0].equals(name) && pattern.contains(rule[1])) return Optional.of(rule[2]);
        }
        String[] source = switch (name) {
            case "projectId" -> new String[] {null, IntegrationTestSupport.DEMO_PROJECT};
            case "workflowId" -> new String[] {null, IntegrationTestSupport.DEMO_WORKFLOW};
            case "processId", "fromProcessId", "toProcessId" -> new String[] {null, "prc_demo_input"};
            case "processIoId", "ioId" -> new String[] {null, "pio_demo_input_out"};
            case "connectionId" -> new String[] {null, "pcn_demo_input_to_mix"};
            case "itemId", "targetItemId" -> new String[] {null, DEMO_ITEM};
            case "userId" -> new String[] {null, IntegrationTestSupport.DEMO_OWNER};
            case "bomId" -> new String[] {"bom_header", "bom_id"};
            case "lotId" -> new String[] {"lot_master", "lot_id"};
            case "ruleId" -> new String[] {"flow_rule", "rule_id"};
            case "revisionId", "fromRevisionId", "toRevisionId" -> new String[] {"workflow_revision", "workflow_revision_id"};
            case "profileId" -> new String[] {"connector_profile", "profile_id"};
            case "jobId" -> new String[] {"integration_job", "job_id"};
            case "instructionId" -> new String[] {"work_instruction", "instruction_id"};
            case "planId" -> pattern.startsWith("/inventory-count-plans") ? new String[] {"inventory_count_plan", "plan_id"} : null;
            case "scheduleId" -> pattern.startsWith("/projects/") ? new String[] {"worker_schedule", "schedule_id"} : null;
            case "stepId" -> pattern.startsWith("/flow-runs/") ? new String[] {"flow_run_step", "step_id"} : guess(name);
            case "invoiceId" -> pattern.startsWith("/sales-invoices") ? new String[] {"sales_invoice", "invoice_id"}
                : pattern.startsWith("/purchase-invoices") ? new String[] {"purchase_invoice", "invoice_id"} : null;
            case "paymentId" -> pattern.startsWith("/customer-payments") ? new String[] {"customer_payment", "payment_id"}
                : pattern.startsWith("/supplier-payments") ? new String[] {"supplier_payment", "payment_id"} : null;
            case "contactId" -> pattern.startsWith("/collection-contacts") ? new String[] {"collection_contact", "contact_id"} : guess(name);
            case "shipmentId" -> new String[] {"sales_shipment", "shipment_id"};
            case "inventoryTransactionId" -> new String[] {"inventory_transaction", "inventory_transaction_id"};
            default -> guess(name);
        };
        if (source == null) return Optional.empty();
        if (source[0] == null) return Optional.of(source[1]);
        String key = source[0] + "." + source[1];
        if (!found.containsKey(key)) found.put(key, row(source[0], source[1]));
        return Optional.ofNullable(found.get(key));
    }

    private static String[] guess(String name) {
        if (!name.endsWith("Id") || name.length() < 3) return null;
        String column = name.replaceAll("([a-z0-9])([A-Z])", "$1_$2").toLowerCase();
        return new String[] {column.substring(0, column.length() - 3), column};
    }

    /** One id from the table whose project (its own, its workflow's or its flow run's) meets the condition. */
    private String row(String table, String column) {
        List<String> columns = jdbc.queryForList("select column_name from information_schema.columns where table_schema='public' "
            + "and table_name=? and column_name in (?, 'project_id', 'workflow_id', 'flow_run_id')", String.class, table, column);
        if (!columns.contains(column)) return null;
        String sql;
        if (columns.contains("project_id")) {
            sql = "select t." + column + "::text from " + table + " t where t.project_id is not null and t.project_id "
                + projectCondition + " order by 1 limit 1";
        } else if (columns.contains("workflow_id")) {
            sql = "select t." + column + "::text from " + table + " t join workflow w on w.workflow_id = t.workflow_id "
                + "where w.project_id " + projectCondition + " order by 1 limit 1";
        } else if (columns.contains("flow_run_id") && !"flow_run".equals(table)) {
            sql = "select t." + column + "::text from " + table + " t join flow_run r on r.flow_run_id = t.flow_run_id "
                + "join workflow w on w.workflow_id = r.workflow_id where w.project_id " + projectCondition + " order by 1 limit 1";
        } else {
            return null;
        }
        return jdbc.queryForList(sql, String.class, project).stream().findFirst().orElse(null);
    }

    /** A user copied from the demo owner, so it can sign in, but a member of nothing. */
    static String user(JdbcTemplate jdbc, String id) {
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local",
            IntegrationTestSupport.DEMO_OWNER);
        return id;
    }

    /**
     * Rows of the kinds the demo seed lacks, made by the demo owner in the demo project, so the calls by their id are
     * swept too. One that fails is just not covered; {@code code} keeps the codes of two sweeps apart.
     */
    static void seedRows(MockMvc mockMvc, ObjectMapper objectMapper, String ownerBearer, String code) throws Exception {
        String project = IntegrationTestSupport.DEMO_PROJECT;
        for (Map.Entry<String, Map<String, Object>> seed : Map.<String, Map<String, Object>>of(
            "/equipments", Map.of("projectId", project, "equipmentCode", code.toUpperCase(), "equipmentName", code,
                "equipmentType", "machine"),
            "/work-orders", Map.of("projectId", project, "workOrderTitle", code),
            "/lots", Map.of("projectId", project, "itemId", DEMO_ITEM, "lotNo", code.toUpperCase()),
            "/boms", Map.of("projectId", project, "targetItemId", DEMO_ITEM, "bomName", code, "baseQuantity", 1,
                "baseUnit", "ea"),
            "/flow-rules", Map.of("projectId", project, "targetType", "workflow", "targetId", IntegrationTestSupport.DEMO_WORKFLOW,
                "ruleName", code, "conditionExpression", "a > 1")).entrySet()) {
            seed(mockMvc, objectMapper, ownerBearer, seed.getKey(), seed.getValue());
        }
        // Money in and out: the payments name a partner, so that one comes first.
        JsonNode partner = objectMapper.readTree(seed(mockMvc, objectMapper, ownerBearer, "/partners", Map.of("projectId", project,
            "partnerName", code, "customer", true, "supplier", true))).path("data");
        String partnerId = partner.path("partnerId").asText();
        seed(mockMvc, objectMapper, ownerBearer, "/customer-payments", Map.of("projectId", project, "partnerId", partnerId,
            "receivedOn", "2041-09-01", "amount", 1000, "method", "cash", "requestId", code + "-in"));
        seed(mockMvc, objectMapper, ownerBearer, "/collection-contacts", Map.of("projectId", project, "partnerId", partnerId,
            "contactedOn", "2026-01-05", "method", "phone", "requestId", code + "-asked"));
        seed(mockMvc, objectMapper, ownerBearer, "/supplier-payments", Map.of("projectId", project, "partnerId", partnerId,
            "paidOn", "2041-09-01", "amount", 1000, "method", "cash", "requestId", code + "-out"));
        // A project that lists a supplier takes purchase orders from listed ones only (docs/domain/purchasing.md PO20), and
        // other tests order in this project by any name: the partner does not stay a supplier.
        String left = seed(mockMvc, objectMapper, ownerBearer, HttpMethod.PUT, "/partners/" + partnerId, Map.of("partnerName", code,
            "customer", true, "supplier", false, "expectedVersion", partner.path("version").asLong()));
        if (objectMapper.readTree(left).path("data").path("supplier").asBoolean(true)) {
            throw new IllegalStateException("The sweep's partner is still a supplier of the demo project: " + left);
        }
    }

    private static String seed(MockMvc mockMvc, ObjectMapper objectMapper, String ownerBearer, String path, Map<String, Object> body)
        throws Exception {
        return seed(mockMvc, objectMapper, ownerBearer, HttpMethod.POST, path, body);
    }

    private static String seed(MockMvc mockMvc, ObjectMapper objectMapper, String ownerBearer, HttpMethod method, String path,
        Map<String, Object> body) throws Exception {
        return mockMvc.perform(request(method, path).header("Authorization", ownerBearer).contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsBytes(body))).andReturn().getResponse().getContentAsString();
    }
}
