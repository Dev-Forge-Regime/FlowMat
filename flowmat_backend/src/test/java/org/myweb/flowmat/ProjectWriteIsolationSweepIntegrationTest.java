package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.constraints.Email;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.Parameter;
import java.lang.reflect.RecordComponent;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Matcher;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.MockMultipartHttpServletRequestBuilder;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ValueConstants;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * Every write the API has, called by someone who must not write to the demo project (docs/operations/pilot-readiness.md
 * §4 P-4): an outsider who owns a project of their own and is no member of the demo project, and a viewer of the demo
 * project. Like {@link ProjectIsolationSweepIntegrationTest} for reads, the sweep reads the handler mappings, so a new
 * POST, PUT, PATCH or DELETE is called without anyone adding it to a list.
 *
 * <p>Each answer must be 403 or 404. Anything else fails, a 400, 409 or 422 too, because then a body check answered
 * before the access check and the sweep cannot tell whether the access check is there at all. The few answers whose
 * cause was read and found to be refused anyway are in {@link #CHECKED_EXCEPTIONS}; POSTs that only read, which a viewer
 * may make, are in {@link #VIEWER_MAY}; writes an outsider or a viewer can really make are in {@link #KNOWN_HOLES} until a
 * person fixes them. The lists only shrink. A write the sweep cannot
 * fill is left out with its reason, printed under "Left out", and their number cannot grow past {@link #MAX_LEFT_OUT}.
 */
@AutoConfigureMockMvc
class ProjectWriteIsolationSweepIntegrationTest extends IntegrationTestSupport {

    /** Writes about the caller alone or global, which a stranger to the demo project is meant to reach. */
    private static final Map<String, String> NOT_PROJECT_DATA = Map.ofEntries(
        Map.entry("/auth/", "sign-in, sign-up and the caller's own session"),
        Map.entry("/users/me", "the caller's own account"),
        Map.entry("/me/", "the caller's own settings"),
        Map.entry("/notifications", "the caller's own notifications"),
        Map.entry("/project-invites/me", "invites addressed to the caller"));

    /**
     * Values a write checks before its access check that no annotation tells the sweep about, so that the write reaches
     * the access check. Key: "METHOD pattern".
     */
    private static final Map<String, Map<String, Object>> BODY_HINTS = Map.ofEntries(
        Map.entry("PUT /equipments/{equipmentId}/hourly-cost", Map.of("hourlyCost", 1, "expectedVersion", 0)),
        Map.entry("PUT /items/{itemId}/disposal-cost", Map.of("disposalCost", 1, "expectedVersion", 0)),
        Map.entry("PUT /items/{itemId}/setup-attributes", Map.of("attributes", Map.of(), "expectedVersion", 0)),
        Map.entry("PUT /equipments/{equipmentId}/setup-changeovers/{changeoverId}", Map.of("fromAttributes", Map.of("a", "b"), "toAttributes", Map.of(),
            "priority", 1, "minutes", 1, "expectedVersion", 0)),
        Map.entry("PUT /processes/{processId}/executor", Map.of("expectedVersion", 0)),
        Map.entry("POST /workflows/{workflowId}/pack-nodes", Map.of("packId", "signal-processing", "nodeTypeId", "read-signal")),
        // effectiveTo must be present even when empty.
        Map.entry("POST /boms/{bomId}/effectivity", withNull(Map.of("effectiveFrom", LocalDate.now().toString()), "effectiveTo")),
        // Another product than the BOM's own, so the copy goes on to make the new BOM.
        Map.entry("POST /boms/{bomId}/copy", Map.of("targetItemId", "itm_sweep_other")),
        Map.entry("POST /customer-payments/bank-import", Map.of("projectId", DEMO_PROJECT, "rows", List.of())),
        // requestId is a String the service reads as a UUID before its access check.
        Map.entry("POST /flow-runs/{flowRunId}/steps/{stepId}/executor-calls", Map.of("requestId", UUID.randomUUID().toString())));

    /**
     * Answers that are neither 403 nor 404 whose cause was read: a check of the body comes before the access check, and the
     * access check still refuses once the body is right. Key: "METHOD pattern as role".
     */
    private static final Map<String, String> CHECKED_EXCEPTIONS = Map.of(
        "POST /projects/{projectId}/workers/{userId}/days/copy as viewer",
        "WorkerCalendarService.copyDays reads the project, then checks the worker copied to, then requireEditor calls "
            + "requireProjectWriteAccess before anything is copied",
        "POST /projects/{projectId}/workers/{userId}/shifts/copy as viewer",
        "WorkerCalendarService.copyShifts reads the project, then checks each worker copied to, and requireEditor calls "
            + "requireProjectWriteAccess for each before anything is copied");

    /**
     * POSTs that only read or that change the caller's own setting, so the project's read access is enough by design and a
     * viewer gets past it to the body check. An outsider is still refused. Key: "METHOD pattern as viewer".
     */
    private static final Map<String, String> VIEWER_MAY = Map.of(
        "POST /workflows/{workflowId}/plan-previews as viewer",
        "a plan preview saves nothing; ProductionPlanService.preview checks read access (PlanAccessIntegrationTest)",
        "POST /work-orders/plan-suggestions as viewer",
        "suggestions save nothing; WorkOrderPlanService.batchOrders checks read access",
        "POST /work-orders/plan-order as viewer",
        "an order suggestion saves nothing; it takes the same batch and read check as plan-suggestions",
        "POST /sales-credit-notes/preview as viewer",
        "a preview saves nothing; CreditNoteService.preview is a read-only transaction and checks read access",
        "POST /purchase-credit-notes/preview as viewer",
        "a preview saves nothing; PurchaseCreditNoteService.preview is a read-only transaction and checks read access",
        "PUT /notification-subscriptions as viewer",
        "the caller's own subscription to a project they can read; NotificationSubscriptionService.set checks read access");

    /** Writes an outsider or a viewer can really make. Not fixed in a test change: a person decides (AGENTS.md, high risk). */
    private static final Map<String, String> KNOWN_HOLES = Map.of();

    /** The sizes of the three lists above when they were last read through; a list that grows past them fails. */
    private static final int CHECKED_EXCEPTION_COUNT = 2;
    private static final int VIEWER_MAY_COUNT = 6;
    private static final int KNOWN_HOLE_COUNT = 0;

    /**
     * Writes the sweep cannot fill (an id of something that is in no project) or that are not
     * project data: 45 of 344 (2027-01-01). {@link ProjectSweepRows} makes the rows, so it is the same whatever ran before.
     */
    private static final int MAX_LEFT_OUT = 45;

    /** Requests swept, each write once as outsider and once as viewer: 299 writes (2027-01-01). */
    private static final int MIN_SWEPT = 598;

    /** A one-pixel picture, for the writes that take a file. */
    private static final byte[] PNG = Base64.getDecoder().decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    /** Which of {@link ProjectSweepRows} an id names: the name, a part of the path and the table; the first that fits is taken. */
    private static final String[][] IDS = {
        {"date", "", null, LocalDate.now().toString()},
        {"itemId", "", "item"}, {"targetItemId", "", "item"}, {"invoiceId", "/purchase-", "purchase_invoice"}, {"invoiceId", "/sales-", "sales_invoice"},
        {"paymentId", "/customer-", "customer_payment"}, {"paymentId", "/supplier-", "supplier_payment"},
        {"refundId", "/customer-", "customer_refund"}, {"refundId", "/supplier-", "supplier_refund"},
        {"creditNoteId", "/purchase-", "purchase_credit_note"}, {"creditNoteId", "/sales-", "sales_credit_note"},
        {"returnId", "/purchase-", "purchase_return"}, {"returnId", "/sales-", "sales_return"},
        {"memoryId", "/depositors", "bank_depositor_memory"}, {"memoryId", "/payees", "bank_payee_memory"},
        {"changeoverId", "/setup-changeovers", "equipment_setup_changeover"}, {"changeoverId", "/changeovers", "equipment_changeover"},
        {"scheduleId", "/equipments", "equipment_schedule"}, {"scheduleId", "/workers", "worker_schedule"},
        {"stepId", "/flow-runs", "flow_run_step"}, {"stepId", "", "work_instruction_step"},
        {"lineId", "/inventory-count-plans", "inventory_count_plan_line"}, {"planId", "/inventory-count-plans", "inventory_count_plan"},
        {"correctionId", "", "production_run_correction"}, {"runEquipmentTimeId", "", "production_run_equipment_time"},
        {"runLaborId", "", "production_run_labor"}, {"runSetupId", "", "production_run_setup"}, {"productionRunItemId", "", "production_run_item"},
        {"productionRunId", "", "production_run"}, {"callId", "", "flow_run_executor_call"}, {"executionId", "", "flow_run_http_execution"},
        {"flowRunId", "", "flow_run"}, {"revisionId", "", "workflow_revision"}, {"workflowRevisionId", "", "workflow_revision"},
        {"activityId", "", "crm_activity"}, {"allocationId", "", "stock_allocation"}, {"annotationId", "", "canvas_annotation"},
        {"attachmentId", "", "instruction_attachment"}, {"attendanceId", "", "worker_attendance"}, {"bomId", "", "bom_header"}, {"bomLineId", "", "bom_line"},
        {"codeId", "", "customer_item_code"}, {"contactId", "/collection-contacts", "collection_contact"}, {"contactId", "", "crm_contact"}, {"expenseId", "", "company_expense"}, {"expensePlanId", "", "expense_plan"}, {"costId", "", "purchase_cost"}, {"correctiveActionId", "", "corrective_action"}, {"dayOffId", "", "worker_day_off"}, {"defectLogId", "", "defect_log"},
        {"downtimeId", "", "equipment_downtime"}, {"equipmentId", "", "equipment"}, {"guidedViewId", "", "workflow_guided_view"},
        {"holidayId", "", "project_holiday"}, {"imageId", "", "drawing_image"}, {"instructionId", "", "work_instruction"}, {"inventoryId", "", "inventory"}, {"fromInventoryId", "", "inventory"}, {"shipmentLineId", "", "sales_shipment_line"},
        {"inventoryTransactionId", "", "inventory_transaction"}, {"inviteId", "", "project_invite"}, {"jobId", "", "integration_job"},
        {"locationId", "", "storage_location"}, {"lotId", "", "lot_master"}, {"nonconformityId", "", "nonconformity"}, {"opportunityId", "", "opportunity"},
        {"partnerId", "", "partner"}, {"priceId", "", "sales_price"}, {"profileId", "", "connector_profile"}, {"purchaseOrderId", "", "purchase_order"},
        {"rateId", "", "worker_labor_rate"}, {"receiptId", "", "purchase_receipt"}, {"reservationId", "", "sales_order_reservation"}, {"ruleId", "", "flow_rule"},
        {"salesOrderId", "", "sales_order"}, {"shipmentId", "", "sales_shipment"}, {"standardId", "", "inspection_standard"}, {"supplierId", "", "partner"},
        {"taskId", "", "warehouse_task"}, {"tierId", "", "sales_price_tier"}, {"workOrderId", "", "work_order"}, {"writeOffId", "", "sales_write_off"}};

    private static final List<RequestMethod> WRITES = List.of(RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH,
        RequestMethod.DELETE);

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private jakarta.persistence.EntityManagerFactory entityManagerFactory;
    @Autowired @Qualifier("requestMappingHandlerMapping") private RequestMappingHandlerMapping mappings;

    private record Call(RequestMethod method, String pattern, HandlerMethod handler) {}

    /** ERP writes that save no record of the project, so they stay possible once its ERP has moved. Key: "METHOD pattern". */
    private static final Map<String, String> ERP_READS = Map.of(
        "POST /sales-credit-notes/preview", "CreditNoteService.preview is a read-only transaction",
        "POST /purchase-credit-notes/preview", "PurchaseCreditNoteService.preview is a read-only transaction");
    private static final int ERP_READ_COUNT = 2;
    /** Units belong to every project at once, so no project's move closes them. */
    private static final String[] ERP_OF_NO_PROJECT = {"POST /units", "PUT /units/{unitId}", "DELETE /units/{unitId}"};
    /** ERP writes swept with the project's ERP moved: 134 (2027-01-02). */
    private static final int MIN_ERP_SWEPT = 134;

    @Test
    void neitherAnOutsiderNorAViewerWritesToThisProject() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        String outsider = ProjectSweepIds.user(jdbc, "wiso-" + tag);
        String viewer = ProjectSweepIds.user(jdbc, "wview-" + tag);
        mockMvc.perform(post("/projects").header("Authorization", bearer(outsider)).contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsBytes(Map.of("projectName", "Outsider factory", "ownerId", outsider))));
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role,member_status,invited_by,joined_at) "
            + "values (?,?,?,'viewer','active',?,now())", "pm-wview-" + tag, DEMO_PROJECT, viewer, DEMO_OWNER);
        ProjectSweepRows rows = new ProjectSweepRows(jdbc, "wiso-" + tag);
        try {
            sweep(rows.insert(), outsider, viewer);
        } finally {
            rows.remove();
        }
    }

    private void sweep(ProjectSweepRows rows, String outsider, String viewer) throws Exception {
        // Every write once per role. Deletes go last so that a delete that wrongly works cannot empty the rows the
        // other writes are filled from.
        ProjectSweepIds ids = new ProjectSweepIds(jdbc, "= ?", DEMO_PROJECT);
        for (String[] one : IDS) ids.prefer(one[0], one[1], one.length > 3 ? one[3] : rows.id(one[2]));
        List<Call> calls = new ArrayList<>();
        TreeMap<String, String> leftOut = new TreeMap<>();
        for (Map.Entry<RequestMappingInfo, HandlerMethod> entry : mappings.getHandlerMethods().entrySet()) {
            RequestMappingInfo info = entry.getKey();
            for (RequestMethod method : info.getMethodsCondition().getMethods()) {
                if (!WRITES.contains(method)) continue;
                for (String pattern : info.getPatternValues()) {
                    String name = method + " " + pattern;
                    Optional<String> self = NOT_PROJECT_DATA.keySet().stream().filter(pattern::startsWith).findFirst();
                    if (self.isPresent()) {
                        leftOut.put(name, "not project data: " + NOT_PROJECT_DATA.get(self.get()));
                        continue;
                    }
                    StringBuilder why = new StringBuilder();
                    if (write(method, pattern, entry.getValue(), ids, why).isEmpty()) leftOut.put(name, why.toString());
                    else calls.add(new Call(method, pattern, entry.getValue()));
                }
            }
        }
        calls.sort((a, b) -> Boolean.compare(a.method() == RequestMethod.DELETE, b.method() == RequestMethod.DELETE));

        List<String> swept = new ArrayList<>();
        TreeMap<String, String> wrong = new TreeMap<>();
        TreeSet<String> seenListed = new TreeSet<>();
        for (Call call : calls) {
            for (Map.Entry<String, String> role : Map.of("outsider", outsider, "viewer", viewer).entrySet()) {
                // A new request each time: a builder keeps every header it was given, so a reused one sends the first token.
                AbstractMockHttpServletRequestBuilder<?> request = write(call.method(), call.pattern(), call.handler(), ids, new StringBuilder())
                    .orElseThrow();
                var response = mockMvc.perform(request.header("Authorization", bearer(role.getValue()))).andReturn().getResponse();
                int status = response.getStatus();
                String key = call.method() + " " + call.pattern() + " as " + role.getKey();
                swept.add(key + " " + status);
                if (status == 403 || status == 404) continue;
                // A checked exception is a body check answering first, so it stays a 4xx; a 2xx there is a new hole.
                boolean checked = CHECKED_EXCEPTIONS.containsKey(key) && status >= 400 && status < 500;
                if (checked || VIEWER_MAY.containsKey(key) || KNOWN_HOLES.containsKey(key)) {
                    seenListed.add(key);
                    continue;
                }
                String body = response.getContentAsString();
                wrong.put(key, status + " " + body.substring(0, Math.min(body.length(), 200)));
            }
        }

        System.out.println("Write isolation sweep called " + swept.size() + " requests:\n  " + String.join("\n  ", swept));
        TreeMap<String, TreeSet<String>> byReason = new TreeMap<>();
        leftOut.forEach((write, reason) -> byReason.computeIfAbsent(reason, r -> new TreeSet<>()).add(write));
        StringBuilder left = new StringBuilder();
        byReason.forEach((reason, writes) -> left.append("\n  ").append(reason).append(" (").append(writes.size()).append(")")
            .append(writes.stream().map(w -> "\n    " + w).reduce("", String::concat)));
        System.out.println("Left out " + leftOut.size() + " writes:" + left);
        TreeSet<String> stale = new TreeSet<>(CHECKED_EXCEPTIONS.keySet());
        stale.addAll(VIEWER_MAY.keySet());
        stale.addAll(KNOWN_HOLES.keySet());
        stale.removeAll(seenListed);
        if (!stale.isEmpty()) System.out.println("Listed but now 403 or 404 (drop from the list):\n  " + String.join("\n  ", stale));
        if (!KNOWN_HOLES.isEmpty()) System.out.println("Known holes:\n  " + String.join("\n  ", KNOWN_HOLES.keySet()));

        StringBuilder report = new StringBuilder();
        wrong.forEach((key, answer) -> report.append("\n  ").append(key).append(" -> ").append(answer));
        assertThat(wrong).as("writes answered neither 403 nor 404 and not listed:" + report).isEmpty();
        assertThat(CHECKED_EXCEPTIONS).as("checked exceptions only shrink").hasSizeLessThanOrEqualTo(CHECKED_EXCEPTION_COUNT);
        assertThat(VIEWER_MAY).as("viewer reads by POST only shrink").hasSizeLessThanOrEqualTo(VIEWER_MAY_COUNT);
        assertThat(KNOWN_HOLES).as("known holes only shrink").hasSizeLessThanOrEqualTo(KNOWN_HOLE_COUNT);
        assertThat(leftOut).as("writes left out only shrink").hasSizeLessThanOrEqualTo(MAX_LEFT_OUT);
        assertThat(swept).as("requests swept").hasSizeGreaterThanOrEqualTo(MIN_SWEPT);
    }

    /**
     * Once an operator marked the project's ERP as moved (docs/architecture/adr/ADR-124-erp-moved-mark.md), its owner gets the same
     * refusal from every ERP write, and every ERP table stays as it was. A new ERP write is called here without anyone adding it.
     */
    @Test
    void noErpWriteGetsThroughOnceTheErpHasMoved() throws Exception {
        ProjectSweepRows rows = new ProjectSweepRows(jdbc, "wmov-" + UUID.randomUUID().toString().substring(0, 8));
        try {
            rows.insert();
            ProductMoves.moved(jdbc, DEMO_PROJECT);
            sweepMoved(rows);
        } finally {
            ProductMoves.forget(jdbc, DEMO_PROJECT);
            rows.remove();
        }
    }

    private void sweepMoved(ProjectSweepRows rows) throws Exception {
        ProjectSweepIds ids = new ProjectSweepIds(jdbc, "= ?", DEMO_PROJECT);
        for (String[] one : IDS) ids.prefer(one[0], one[1], one.length > 3 ? one[3] : rows.id(one[2]));
        Map<String, String> before = ProductMoves.erpRecords(jdbc, entityManagerFactory, DEMO_PROJECT);
        TreeMap<String, String> wrong = new TreeMap<>();
        TreeSet<String> leftOut = new TreeSet<>();
        TreeSet<String> seenReads = new TreeSet<>();
        int swept = 0;
        for (Map.Entry<RequestMappingInfo, HandlerMethod> entry : mappings.getHandlerMethods().entrySet()) {
            if (!ProductMoves.isErp(entry.getValue().getBeanType())) continue;
            for (RequestMethod method : entry.getKey().getMethodsCondition().getMethods()) {
                if (!WRITES.contains(method)) continue;
                for (String pattern : entry.getKey().getPatternValues()) {
                    String name = method + " " + pattern;
                    var request = write(method, pattern, entry.getValue(), ids, new StringBuilder());
                    if (request.isEmpty()) {
                        leftOut.add(name);
                        continue;
                    }
                    var response = mockMvc.perform(request.get().header("Authorization", bearer(DEMO_OWNER))).andReturn().getResponse();
                    String body = response.getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
                    swept++;
                    if (response.getStatus() == 409 && body.contains(ProductMoves.REFUSAL)) continue;
                    if (ERP_READS.containsKey(name)) seenReads.add(name);
                    else wrong.put(name, response.getStatus() + " " + body.substring(0, Math.min(body.length(), 200)));
                }
            }
        }
        System.out.println("ERP writes swept with the ERP moved: " + swept + "; left out: " + leftOut);
        StringBuilder report = new StringBuilder();
        wrong.forEach((key, answer) -> report.append("\n  ").append(key).append(" -> ").append(answer));
        assertThat(wrong).as("ERP writes not refused as moved:" + report).isEmpty();
        assertThat(ProductMoves.erpRecords(jdbc, entityManagerFactory, DEMO_PROJECT)).as("ERP tables").isEqualTo(before);
        assertThat(seenReads).as("listed reads").isEqualTo(new TreeSet<>(ERP_READS.keySet())).hasSizeLessThanOrEqualTo(ERP_READ_COUNT);
        assertThat(leftOut).as("ERP writes that name no project").containsExactlyInAnyOrder(ERP_OF_NO_PROJECT);
        assertThat(swept).as("ERP writes swept").isGreaterThanOrEqualTo(MIN_ERP_SWEPT);
    }

    /**
     * The write with every id in the path, the parameters and the body filled from the demo project, and the body's other
     * fields given the smallest value that passes bean validation; empty, with the reason in {@code why}, when it cannot be.
     */
    private Optional<AbstractMockHttpServletRequestBuilder<?>> write(RequestMethod method, String pattern, HandlerMethod handler,
        ProjectSweepIds ids, StringBuilder why) throws Exception {
        StringBuilder path = new StringBuilder();
        Matcher matcher = ProjectSweepIds.VARIABLE.matcher(pattern);
        int at = 0;
        boolean hasProjectData = false;
        while (matcher.find()) {
            Optional<String> id = ids.id(matcher.group(1), pattern);
            if (id.isEmpty()) {
                why.append("path value it cannot fill: {").append(matcher.group(1)).append("}");
                return Optional.empty();
            }
            path.append(pattern, at, matcher.start()).append(id.get());
            at = matcher.end();
            hasProjectData = true;
        }
        path.append(pattern.substring(at));
        HttpMethod http = HttpMethod.valueOf(method.name());
        List<Parameter> files = Arrays.stream(handler.getMethod().getParameters()).filter(p -> MultipartFile.class.isAssignableFrom(p.getType())).toList();
        AbstractMockHttpServletRequestBuilder<?> request;
        if (files.isEmpty()) {
            request = MockMvcRequestBuilders.request(http, path.toString());
        } else {
            MockMultipartHttpServletRequestBuilder upload = MockMvcRequestBuilders.multipart(http, path.toString());
            for (Parameter file : files) upload.file(new MockMultipartFile(file.getAnnotation(RequestPart.class).value(), "sweep.png", "image/png", PNG));
            request = upload;
        }
        boolean[] filled = {false};
        Object content = null;
        for (Parameter parameter : handler.getMethod().getParameters()) {
            if (files.contains(parameter)) continue;
            if (parameter.getAnnotation(RequestPart.class) != null) {
                why.append("a part that is not a file: ").append(parameter.getName());
                return Optional.empty();
            }
            if (parameter.getAnnotation(RequestBody.class) != null) {
                content = body(parameter.getParameterizedType(), pattern, ids, filled, 0);
                continue;
            }
            RequestParam param = parameter.getAnnotation(RequestParam.class);
            if (param == null || parameter.getAnnotation(PathVariable.class) != null) continue;
            String name = !param.name().isEmpty() ? param.name() : !param.value().isEmpty() ? param.value() : parameter.getName();
            // Checked before the access check where a delete asks for it, though not marked as required.
            if (name.equals("expectedVersion")) request.param(name, "0");
            Optional<String> id = name.endsWith("Id") ? ids.id(name, pattern) : Optional.empty();
            if (id.isPresent()) {
                request.param(name, id.get());
                hasProjectData = true;
            } else if (param.required() && ValueConstants.DEFAULT_NONE.equals(param.defaultValue())) {
                why.append("required parameter it cannot fill: ").append(name);
                return Optional.empty();
            }
        }
        Map<String, Object> hint = BODY_HINTS.get(method + " " + pattern);
        if (hint != null) {
            Map<String, Object> merged = content instanceof Map<?, ?> map ? new LinkedHashMap<>(cast(map)) : new LinkedHashMap<>();
            merged.putAll(hint);
            content = merged;
        }
        // A handler that reads the body itself still wants JSON; a delete sends none unless it declares one.
        if (content == null && method != RequestMethod.DELETE && files.isEmpty()) content = Map.of();
        if (content != null) request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsBytes(content));
        hasProjectData |= filled[0];
        if (!hasProjectData) {
            why.append("no project id in the path, parameters or body");
            return Optional.empty();
        }
        return Optional.of(request);
    }

    private static Map<String, Object> withNull(Map<String, Object> values, String empty) {
        Map<String, Object> map = new LinkedHashMap<>(values);
        map.put(empty, null);
        return map;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> cast(Map<?, ?> map) {
        return (Map<String, Object>) map;
    }

    /**
     * The smallest body of this type: ids from the demo project ({@code filled} says one was found), and a value for each
     * field validation would refuse empty, one element for a list that must not be empty. An id it cannot fill is "x".
     */
    private Object body(Type type, String pattern, ProjectSweepIds ids, boolean[] filled, int depth) {
        Class<?> raw = raw(type);
        if (Map.class.isAssignableFrom(raw)) {
            filled[0] = true;
            return Map.of("projectId", DEMO_PROJECT);
        }
        if (Collection.class.isAssignableFrom(raw) || raw.isArray()) return List.of();
        if (raw.isPrimitive() || raw.getName().startsWith("java.") || raw.getName().startsWith("com.fasterxml.")
            || depth > 3) {
            return Map.of();
        }
        Map<String, Object> body = new LinkedHashMap<>();
        for (Map.Entry<String, Field> field : fields(raw).entrySet()) {
            String name = field.getKey();
            Field f = field.getValue();
            if (name.endsWith("Id") && f.getType() == String.class) {
                Optional<String> id = ids.id(name, pattern);
                if (id.isPresent()) {
                    body.put(name, id.get());
                    filled[0] = true;
                } else if (required(f)) {
                    body.put(name, "x");
                }
                continue;
            }
            if (!required(f)) continue;
            Object value = value(f);
            if (value instanceof List<?> && notEmpty(f) && f.getGenericType() instanceof ParameterizedType list) {
                Type element = list.getActualTypeArguments()[0];
                Class<?> elementClass = raw(element);
                value = List.of(elementClass == String.class ? "x" : body(element, pattern, ids, filled, depth + 1));
            } else if (value == null && !f.getType().getName().startsWith("java.")) {
                value = body(f.getGenericType(), pattern, ids, filled, depth + 1);
            }
            if (value != null) body.put(name, value);
        }
        return body;
    }

    private static Class<?> raw(Type type) {
        if (type instanceof Class<?> c) return c;
        if (type instanceof ParameterizedType p) return (Class<?>) p.getRawType();
        return Object.class;
    }

    private static boolean notEmpty(Field f) {
        return Arrays.stream(f.getAnnotations()).map(a -> a.annotationType().getSimpleName())
            .anyMatch(n -> n.startsWith("NotEmpty") || n.startsWith("Size"));
    }

    private static Map<String, Field> fields(Class<?> type) {
        Map<String, Field> fields = new LinkedHashMap<>();
        if (type.isRecord()) {
            for (RecordComponent component : type.getRecordComponents()) {
                try {
                    fields.put(component.getName(), type.getDeclaredField(component.getName()));
                } catch (NoSuchFieldException e) {
                    throw new IllegalStateException(e);
                }
            }
            return fields;
        }
        for (Class<?> c = type; c != null && c != Object.class; c = c.getSuperclass()) {
            for (Field f : c.getDeclaredFields()) {
                if (!Modifier.isStatic(f.getModifiers())) fields.putIfAbsent(f.getName(), f);
            }
        }
        return fields;
    }

    /** Whether bean validation refuses this field when it is missing. Record annotations land on the field too. */
    private static boolean required(Field f) {
        return Arrays.stream(f.getAnnotations()).map(a -> a.annotationType().getSimpleName())
            .anyMatch(n -> n.startsWith("NotNull") || n.startsWith("NotBlank") || n.startsWith("NotEmpty")
                || n.startsWith("Positive") || n.startsWith("Min") || n.startsWith("DecimalMin"));
    }

    private static Object value(Field f) {
        Class<?> t = f.getType();
        if (t == String.class) return f.getAnnotation(Email.class) != null ? "sweep@example.com" : "x";
        if (t == Integer.class || t == int.class || t == Long.class || t == long.class) return 1;
        if (t == BigDecimal.class || t == Double.class || t == double.class) return BigDecimal.ONE;
        if (t == Boolean.class || t == boolean.class) return false;
        if (t.isEnum()) return t.getEnumConstants()[0];
        if (t == LocalDate.class) return LocalDate.now().toString();
        if (t == LocalDateTime.class) return LocalDateTime.now().withNano(0).toString();
        if (t == LocalTime.class) return "09:00:00";
        if (t == UUID.class) return UUID.randomUUID().toString();
        if (t == OffsetDateTime.class) return OffsetDateTime.now(ZoneOffset.UTC).withNano(0).toString();
        if (Collection.class.isAssignableFrom(t)) return List.of();
        return null;
    }

    private String bearer(String userId) {
        return "Bearer " + jwtProvider.generateAccessToken(userId);
    }
}
