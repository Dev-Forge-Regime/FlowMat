package org.myweb.flowmat;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * One row of the demo project for each kind of id a write names, so that {@link ProjectWriteIsolationSweepIntegrationTest}
 * sweeps the same writes whatever ran before it. The demo project is shared: {@link #remove} takes the rows away again.
 * Columns that must have a value get one by their name and type; only what that cannot guess is written here.
 */
final class ProjectSweepRows {

    /** In the order their references need: table, then "column=SQL value" for what cannot be guessed. */
    private static final List<String[]> ROWS = List.of(
        row("item"), row("equipment"), row("work_order"), row("bom_header"), row("bom_line"), row("lot_master"), row("partner", "customer_yn='Y'", "supplier_yn='Y'"), row("supplier"),
        row("flow_rule"), row("workflow_revision", "revision_no=(select coalesce(max(revision_no), 0) + 1 from workflow_revision)"), row("inventory", "quantity=1", "available_quantity=1"), row("inventory_transaction"),
        row("storage_location"), row("warehouse_task"), row("stock_allocation"), row("inventory_count_plan"), row("inventory_count_plan_line"),
        row("crm_contact"), row("opportunity"), row("crm_activity"),
        row("purchase_order"), row("purchase_order_line"), row("purchase_receipt"), row("purchase_cost"), row("purchase_return"), row("purchase_invoice"), row("purchase_credit_note"),
        row("supplier_payment"), row("supplier_refund"),
        row("sales_order"), row("sales_order_line"), row("sales_order_reservation"), row("sales_shipment"), row("sales_shipment_line"), row("sales_return"),
        row("sales_invoice"), row("sales_credit_note"), row("sales_write_off"), row("customer_payment"), row("customer_refund"),
        row("collection_contact"), row("bank_depositor_memory"), row("bank_payee_memory"), row("sales_price"), row("sales_price_tier"), row("customer_item_code"), row("expense_plan", "first_month='2099-12-01'"), row("company_expense", "plan_month='2099-12-01'"),
        row("work_instruction"), row("work_instruction_step"), row("instruction_attachment"), row("inspection_standard"),
        row("production_run"), row("production_run_item"), row("production_run_correction"), row("production_run_equipment_time"),
        row("production_run_labor"), row("production_run_setup"),
        row("nonconformity"), row("corrective_action"), row("defect_log"),
        row("connector_profile"), row("connector_profile_version", "operations_json='[{}]'"), row("flow_run"), row("flow_run_step"), row("flow_run_step_attempt"), row("flow_run_executor_call"), row("flow_run_http_execution"),
        row("canvas_annotation"), row("workflow_guided_view", "focus_process_ids='[\"prc_demo_input\"]'"), row("drawing_image"),
        row("integration_job"), row("project_invite"), row("project_holiday"),
        row("equipment_changeover"),
        row("equipment_setup_changeover", "changeover_id='" + UUID.randomUUID() + "'", "from_attributes='{\"a\":\"b\"}'"), row("equipment_downtime", "ends_at=now() + interval '1 hour'"), row("equipment_schedule"),
        row("worker_attendance"), row("worker_day_off"), row("worker_labor_rate"), row("worker_schedule", "effective_from='2099-12-30'"));

    /** The first value a CHECK allows: {@code ANY (ARRAY['a', 'b'])}. */
    private static final Pattern ALLOWED = Pattern.compile("\\(*(\\w+)\\)*(?:::\\w+)? = ANY \\(+ARRAY\\['([^']*)'");

    /** Columns that name another table's id by another name than its own. */
    private static final Map<String, String> REFERENCES = Map.of("order_line_id", "sales_order_line", "shipment_line_id", "sales_shipment_line",
        "target_item_id", "item", "from_item_id", "item", "to_item_id", "item");

    /** A day no other test writes on: some rows are one a day for the demo owner. */
    private static final LocalDate FAR_OFF = LocalDate.of(2099, 12, 30);

    private final JdbcTemplate jdbc;
    private final String code;
    private final Map<String, String> byTable = new LinkedHashMap<>();
    private final Map<String, String> byColumn = new LinkedHashMap<>();

    /** @param code starts every id, and every text that is not one of a few words */
    ProjectSweepRows(JdbcTemplate jdbc, String code) {
        this.jdbc = jdbc;
        this.code = code;
        byColumn.putAll(Map.of("project_id", IntegrationTestSupport.DEMO_PROJECT, "workflow_id", IntegrationTestSupport.DEMO_WORKFLOW,
            "process_id", "prc_demo_input", "node_id", "prc_demo_input", "user_id", IntegrationTestSupport.DEMO_OWNER));
    }

    private static String[] row(String table, String... values) {
        List<String> all = new ArrayList<>(List.of(table));
        all.addAll(List.of(values));
        return all.toArray(String[]::new);
    }

    ProjectSweepRows insert() {
        for (String[] row : ROWS) insert(row);
        return this;
    }

    /** The id of the row in this table. */
    String id(String table) {
        return byTable.get(table);
    }

    /** Newest first, as the references need. */
    void remove() {
        List<String> tables = new ArrayList<>(byTable.keySet());
        for (String table : tables.reversed()) {
            jdbc.update("delete from " + table + " where " + key(table) + " = ?", byTable.get(table));
        }
    }

    private void insert(String[] row) {
        String table = row[0];
        Map<String, String> values = new LinkedHashMap<>();
        for (int at = 1; at < row.length; at++) values.put(row[at].substring(0, row[at].indexOf('=')), row[at].substring(row[at].indexOf('=') + 1));
        Map<String, String> allowed = new LinkedHashMap<>();
        for (String check : jdbc.queryForList("select pg_get_constraintdef(oid) from pg_constraint where conrelid = ?::regclass and contype = 'c'", String.class, table)) {
            Matcher matcher = ALLOWED.matcher(check);
            while (matcher.find()) allowed.putIfAbsent(matcher.group(1), matcher.group(2));
        }
        String key = key(table);
        String id = values.containsKey(key) ? values.get(key).replace("'", "") : code + "-" + (table.length() > 30 ? table.substring(table.length() - 30) : table);
        for (Map<String, Object> column : jdbc.queryForList("select column_name, udt_name, coalesce(character_maximum_length, 1000) size, "
            + "is_nullable = 'NO' and column_default is null needed from information_schema.columns where table_schema = 'public' and table_name = ?", table)) {
            String name = (String) column.get("column_name");
            if (name.equals(key)) values.put(name, "'" + id + "'");
            else if (!values.containsKey(name) && ((Boolean) column.get("needed") || byColumn.containsKey(name))) {
                values.put(name, value(name, (String) column.get("udt_name"), ((Number) column.get("size")).intValue(), allowed));
            }
        }
        try {
            jdbc.update("insert into " + table + "(" + String.join(", ", values.keySet()) + ") values (" + String.join(", ", values.values()) + ")");
        } catch (RuntimeException e) {
            throw new IllegalStateException("The sweep cannot make a row of " + table + "; give ROWS the value it needs. " + values, e);
        }
        byTable.put(table, id);
        byColumn.put(key, id);
    }

    private String value(String name, String type, int size, Map<String, String> allowed) {
        if (byColumn.containsKey(name)) return "'" + byColumn.get(name) + "'";
        if (REFERENCES.containsKey(name)) return "'" + byTable.get(REFERENCES.get(name)) + "'";
        if (allowed.containsKey(name)) return "'" + allowed.get(name) + "'";
        if (name.equals("sha256")) return "'" + "0".repeat(64) + "'";
        if (name.equals("total_amount")) return "2";
        return switch (type) {
            case "date" -> "'" + FAR_OFF + "'";
            case "timestamptz", "timestamp" -> "now()";
            case "time" -> "'09:00'";
            case "uuid" -> "gen_random_uuid()";
            case "json", "jsonb" -> "'{}'";
            case "bool" -> "true";
            case "bytea" -> "''";
            case "varchar", "text", "bpchar" -> name.endsWith("_by") || name.endsWith("_to") ? "'" + IntegrationTestSupport.DEMO_OWNER + "'"
                : "'" + code.substring(0, Math.min(size, code.length())) + "'";
            default -> "1";
        };
    }

    private String key(String table) {
        return jdbc.queryForObject("select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0] "
            + "where i.indrelid = ?::regclass and i.indisprimary", String.class, table);
    }
}
