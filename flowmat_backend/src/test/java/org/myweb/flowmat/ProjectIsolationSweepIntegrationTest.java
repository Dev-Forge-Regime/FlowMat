package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.lang.reflect.Parameter;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Matcher;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ValueConstants;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.mvc.method.RequestMappingInfo;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * Factories kept apart, for every read the API has (docs/operations/pilot-readiness.md §4 P-5): someone who owns a
 * project of their own and is not a member of the demo project calls every GET endpoint with the demo project's ids and
 * must never get its data back. Unlike {@link ProjectAccessIntegrationTest}'s list, nobody has to remember to add a new
 * endpoint: the sweep reads the handler mappings.
 *
 * <p>A read the sweep cannot fill (an id with no row, a required value that is not an id) or that is not project data is
 * left out with its reason, printed under "Left out", and their number cannot grow past {@link #MAX_LEFT_OUT}. Reads that
 * really give another project's data are in {@link #KNOWN_HOLES} until a person fixes them; the list only shrinks.
 */
@AutoConfigureMockMvc
class ProjectIsolationSweepIntegrationTest extends IntegrationTestSupport {

    /** Reads that answer the same for everyone or only about the caller, so a 200 is right. */
    private static final Map<String, String> NOT_PROJECT_DATA = Map.ofEntries(
        Map.entry("/units", "units shared by every project"),
        Map.entry("/users/me", "the caller's own account"),
        Map.entry("/auth/", "sign-in and the caller's own session"),
        Map.entry("/organizations", "the caller's own organizations"),
        Map.entry("/process-templates", "templates shared by every project"),
        Map.entry("/workflow-templates", "templates shared by every project"),
        Map.entry("/notifications", "the caller's own notifications"),
        Map.entry("/project-invites/me", "invites addressed to the caller"),
        Map.entry("/projects/me", "the caller's own projects"),
        Map.entry("/me/", "the caller's own settings"),
        Map.entry("/plans", "the price plans offered to everyone"),
        Map.entry("/domain-packs", "node packs shared by every project"),
        Map.entry("/node-executors", "node executors shared by every project"),
        Map.entry("/project-invites/preview", "an invite read by the token sent to its invitee"),
        Map.entry("/swagger-ui", "the API documentation"),
        Map.entry("/v3/api-docs", "the API documentation"));

    /** Values for required parameters that are not ids, so the read reaches its access check. */
    private static final Map<String, String> QUERY_DEFAULTS = Map.of(
        "from", LocalDate.now().toString(),
        "to", LocalDate.now().plusDays(7).toString(),
        "on", LocalDate.now().toString(),
        "quantity", "1");

    /** Reads that give another project's data. Not fixed in a test change: a person decides (AGENTS.md, high risk). */
    private static final Map<String, String> KNOWN_HOLES = Map.of();

    private static final int KNOWN_HOLE_COUNT = 0;

    /**
     * Reads left out (see the class comment): 36 when this class runs alone (2026-12-19), 94 before the seeded
     * project. Other tests only add rows, so it only shrinks; when it does, lower this to the new number.
     */
    private static final int MAX_LEFT_OUT = 36;

    /** Reads swept: 216 when this class runs alone (2026-12-19), 156 before the seeded project. */
    private static final int MIN_SWEPT = 216;

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private ProjectCalendarQuery calendar;
    @Autowired @Qualifier("requestMappingHandlerMapping") private RequestMappingHandlerMapping mappings;

    @Test
    void someoneFromAnotherProjectReadsNothingOfThisOne() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        String other = ProjectSweepIds.user(jdbc, "iso-" + tag);
        mockMvc.perform(post("/projects").header("Authorization", bearer(other)).contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsBytes(Map.of("projectName", "Other factory", "ownerId", other))));
        ProjectSweepIds.seedRows(mockMvc, objectMapper, bearer(DEMO_OWNER), "iso-" + tag);
        Seeded seeded = seedProject(tag.toUpperCase());
        // The outsider's own project, whose rows are never used to fill an id.
        String otherProject = jdbc.queryForObject("select project_id from project where owner_id=? order by created_at desc limit 1",
            String.class, other);

        // A revision, a profile version or a calendar version is looked up under its own workflow, project or equipment, so
        // those paths take the seeded owner too.
        ProjectSweepIds ids = new ProjectSweepIds(jdbc, "<> ?", otherProject)
            .prefer("workflowId", "/revisions", seeded.workflowId())
            .prefer("workflowId", "/drawing-images", seeded.workflowId())
            .prefer("imageId", "/drawing-images", seeded.imageId())
            .prefer("revisionId", "/revisions", seeded.revisionId())
            .prefer("projectId", "/http-profiles", seeded.projectId())
            .prefer("profileId", "/http-profiles", seeded.profileId())
            .prefer("profileVersionId", "/http-profiles", seeded.profileVersionId())
            .prefer("equipmentId", "/calendar/versions", seeded.equipmentId())
            .prefer("scheduleId", "/calendar/versions", seeded.equipmentScheduleId())
            .prefer("projectId", "/schedules/", seeded.projectId())
            .prefer("scheduleId", "/schedules/", seeded.workerScheduleId());
        List<String> swept = new ArrayList<>();
        TreeMap<String, String> leaks = new TreeMap<>();
        TreeSet<String> seenHoles = new TreeSet<>();
        TreeSet<String> unclear = new TreeSet<>();
        TreeMap<String, String> leftOut = new TreeMap<>();
        for (Map.Entry<RequestMappingInfo, HandlerMethod> entry : mappings.getHandlerMethods().entrySet()) {
            RequestMappingInfo info = entry.getKey();
            if (!info.getMethodsCondition().getMethods().contains(RequestMethod.GET)) continue;
            for (String pattern : info.getPatternValues()) {
                Optional<String> self = NOT_PROJECT_DATA.keySet().stream().filter(pattern::startsWith).findFirst();
                if (self.isPresent()) {
                    leftOut.put(pattern, "not project data: " + NOT_PROJECT_DATA.get(self.get()));
                    continue;
                }
                StringBuilder why = new StringBuilder();
                Optional<MockHttpServletRequestBuilder> request = request(pattern, entry.getValue(), ids, why);
                if (request.isEmpty()) {
                    leftOut.put(pattern, why.toString());
                    continue;
                }
                var response = mockMvc.perform(request.get().header("Authorization", bearer(other))).andReturn().getResponse();
                int status = response.getStatus();
                swept.add(pattern + " " + status);
                if (status >= 300 && status < 500) {
                    if (status != 403 && status != 404) unclear.add(pattern + " answered " + status);
                } else if (KNOWN_HOLES.containsKey(pattern)) {
                    seenHoles.add(pattern);
                } else {
                    String body = response.getContentAsString();
                    leaks.put(pattern, status + " " + body.substring(0, Math.min(body.length(), 200)));
                }
            }
        }

        System.out.println("Isolation sweep covered " + swept.size() + " reads:\n  " + String.join("\n  ", swept));
        TreeMap<String, TreeSet<String>> byReason = new TreeMap<>();
        leftOut.forEach((read, reason) -> byReason.computeIfAbsent(reason, r -> new TreeSet<>()).add(read));
        StringBuilder left = new StringBuilder();
        byReason.forEach((reason, reads) -> left.append("\n  ").append(reason).append(" (").append(reads.size()).append(")")
            .append(reads.stream().map(r -> "\n    " + r).reduce("", String::concat)));
        System.out.println("Left out " + leftOut.size() + " reads:" + left);
        if (!unclear.isEmpty()) System.out.println("Neither 403 nor 404 (not data, worth a look):\n  " + String.join("\n  ", unclear));
        TreeSet<String> stale = new TreeSet<>(KNOWN_HOLES.keySet());
        stale.removeAll(seenHoles);
        if (!stale.isEmpty()) System.out.println("Known holes now refused (drop from the list):\n  " + String.join("\n  ", stale));
        if (!KNOWN_HOLES.isEmpty()) System.out.println("Known holes:\n  " + String.join("\n  ", KNOWN_HOLES.keySet()));

        if (leftOut.size() < MAX_LEFT_OUT) {
            System.out.println("Left out " + leftOut.size() + ", fewer than MAX_LEFT_OUT " + MAX_LEFT_OUT
                + ": when this class runs alone, lower MAX_LEFT_OUT to it and raise MIN_SWEPT to " + swept.size());
        }

        StringBuilder report = new StringBuilder();
        leaks.forEach((read, answer) -> report.append("\n  ").append(read).append(" -> ").append(answer));
        assertThat(leaks).as("reads that gave another project's data or failed:" + report).isEmpty();
        assertThat(KNOWN_HOLES).as("known holes only shrink").hasSizeLessThanOrEqualTo(KNOWN_HOLE_COUNT);
        assertThat(leftOut.size()).as("reads left out only shrink: a new read the sweep cannot fill needs a seeded row or a "
            + "QUERY_DEFAULTS value").isLessThanOrEqualTo(MAX_LEFT_OUT);
        assertThat(swept).as("reads swept").hasSizeGreaterThanOrEqualTo(MIN_SWEPT);
    }

    /**
     * The request with every id filled from a project other than the outsider's, or empty, with the reason in
     * {@code why}, when one cannot be filled.
     */
    private Optional<MockHttpServletRequestBuilder> request(String pattern, HandlerMethod handler, ProjectSweepIds ids,
        StringBuilder why) {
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
        MockHttpServletRequestBuilder request = get(path.toString());
        for (Parameter parameter : handler.getMethod().getParameters()) {
            RequestParam param = parameter.getAnnotation(RequestParam.class);
            if (param == null || parameter.getAnnotation(PathVariable.class) != null) continue;
            String name = !param.name().isEmpty() ? param.name() : !param.value().isEmpty() ? param.value() : parameter.getName();
            // A list of ids is filled with one of them.
            String one = name.endsWith("Ids") ? name.substring(0, name.length() - 1) : name;
            Optional<String> id = one.endsWith("Id") ? ids.id(one, pattern) : Optional.empty();
            if (id.isPresent()) {
                request.param(name, id.get());
                hasProjectData = true;
            } else if (param.required() && ValueConstants.DEFAULT_NONE.equals(param.defaultValue())) {
                if (!QUERY_DEFAULTS.containsKey(name)) {
                    why.append("required parameter it cannot fill: ").append(name);
                    return Optional.empty();
                }
                request.param(name, QUERY_DEFAULTS.get(name));
            }
        }
        if (!hasProjectData) {
            why.append("no project id in the path or parameters");
            return Optional.empty();
        }
        return Optional.of(request);
    }

    private record Seeded(String projectId, String workflowId, String revisionId, String profileId, String profileVersionId,
        String equipmentId, String equipmentScheduleId, String workerScheduleId, String imageId) {}

    /**
     * A project of the demo owner with a row of each kind the demo seed lacks, made through the API as a user would:
     * a production run on a published revision (with its flow run and steps), a lot, stock, a sales order shipped,
     * invoiced and paid, a purchase order received and billed, a supplier payment, an opportunity, a nonconformity, a
     * work instruction, a count plan, an HTTP profile and calendars. The outsider is no member of it.
     */
    private Seeded seedProject(String tag) throws Exception {
        String project = owner(post("/projects"), Map.of("projectName", "Sweep factory " + tag, "ownerId", DEMO_OWNER))
            .path("projectId").asText();
        LocalDate today = calendar.today(project);
        owner(put("/billing-profiles/" + project), new HashMap<>(Map.of("companyName", "Sweep " + tag,
            "businessNumber", "123-45-67891")));
        String bakery = owner(post("/partners"), Map.of("projectId", project, "partnerName", "Bakery " + tag, "customer", true))
            .path("partnerId").asText();
        String mill = owner(post("/partners"), Map.of("projectId", project, "partnerName", "Mill " + tag, "customer", false,
            "supplier", true)).path("partnerId").asText();
        String bread = item(project, "SW-BREAD-" + tag, "N");
        String flour = item(project, "SW-FLOUR-" + tag, "Y");
        owner(post("/lots"), Map.of("projectId", project, "itemId", flour, "lotNo", "SW-" + tag));
        String stock = owner(post("/inventories"), Map.of("projectId", project, "itemId", bread, "quantity", 10, "location", "FG"))
            .path("inventoryId").asText();

        String workflow = owner(post("/workflows"), Map.of("projectId", project, "workflowName", "Sweep " + tag))
            .path("workflowId").asText();
        owner(post("/processes"), Map.of("workflowId", workflow, "processName", "Mix", "nodeType", "process"));
        String revision = owner(post("/workflows/" + workflow + "/revisions"), null).path("workflowRevisionId").asText();
        owner(post("/production-runs/start"), Map.of("projectId", project, "workflowId", workflow, "workflowRevisionId", revision,
            "targetItemId", bread, "plannedOutputQty", 1, "runType", "simulation"));

        JsonNode order = owner(post("/sales-orders"), Map.of("projectId", project, "partnerId", bakery, "orderDate", today.toString(),
            "lines", List.of(Map.of("itemId", bread, "quantity", 2, "unitPrice", 1000))));
        String orderId = order.path("salesOrderId").asText();
        owner(post("/sales-orders/" + orderId + "/confirm"), Map.of("expectedVersion", 0));
        String shipment = owner(post("/sales-shipments"), Map.of("salesOrderId", orderId, "shippedOn", today.toString(),
            "requestId", UUID.randomUUID().toString(), "lines", List.of(Map.of("orderLineId",
                order.path("lines").get(0).path("lineId").asText(), "inventoryId", stock, "quantity", 2)))).path("shipmentId").asText();
        owner(post("/sales-invoices"), Map.of("projectId", project, "partnerId", bakery, "shipmentIds", List.of(shipment),
            "issueDate", today.toString(), "taxType", "taxable", "requestId", UUID.randomUUID().toString()));
        owner(post("/customer-payments"), Map.of("projectId", project, "partnerId", bakery, "receivedOn", today.toString(),
            "amount", new BigDecimal("1000"), "method", "bank_transfer", "allocations", List.of(),
            "requestId", UUID.randomUUID().toString()));

        JsonNode draft = owner(post("/purchase-orders"), Map.of("projectId", project, "supplierName", "Mill " + tag,
            "lines", List.of(Map.of("itemId", bread, "quantity", 2, "unitPrice", 1000))));
        JsonNode po = owner(post("/purchase-orders/" + draft.path("purchaseOrderId").asText() + "/order"), null);
        owner(post("/purchase-orders/" + po.path("purchaseOrderId").asText() + "/receipts"), Map.of("requestId",
            UUID.randomUUID().toString(), "lines", List.of(Map.of("lineId", po.path("lines").get(0).path("lineId").asText(),
                "quantity", 2, "location", "RM"))));
        String receipt = owner(get("/purchase-invoices/candidates").param("projectId", project).param("partnerId", mill), null)
            .get(0).path("receiptId").asText();
        owner(post("/purchase-invoices"), Map.of("projectId", project, "partnerId", mill, "receiptIds", List.of(receipt),
            "issueDate", today.toString(), "taxType", "taxable", "requestId", UUID.randomUUID().toString(),
            "supplierInvoiceNumber", "SW-" + tag));
        owner(post("/supplier-payments"), Map.of("projectId", project, "partnerId", mill, "paidOn", today.toString(),
            "amount", new BigDecimal("1000"), "method", "bank_transfer", "allocations", List.of(),
            "requestId", UUID.randomUUID().toString()));

        owner(post("/opportunities"), Map.of("projectId", project, "partnerId", bakery, "title", "Weekly bread"));
        owner(post("/nonconformities"), Map.of("projectId", project, "title", "Burnt crust"));
        owner(post("/work-instructions"), Map.of("projectId", project, "itemId", bread, "title", "Bread"));
        owner(post("/inventory-count-plans"), Map.of("projectId", project, "requestId", UUID.randomUUID().toString(),
            "blind", true, "note", "Aisle 3", "inventoryIds", List.of(stock)));
        String press = owner(post("/equipments"), Map.of("projectId", project, "equipmentCode", "SW-" + tag, "equipmentName", "press",
            "equipmentType", "machine")).path("equipmentId").asText();
        owner(put("/equipments/" + press + "/calendar"), Map.of("shiftStart", "09:00", "shiftEnd", "17:00",
            "workDays", List.of(1, 2, 3, 4, 5)));
        String pressSchedule = jdbc.queryForObject("select schedule_id from equipment_schedule where equipment_id=? limit 1",
            String.class, press);
        owner(put("/projects/" + project + "/workers/" + DEMO_OWNER + "/shifts"), Map.of("shifts",
            List.of(Map.of("shiftStart", "09:00", "shiftEnd", "17:00", "workDays", List.of(1, 2, 3, 4, 5)))));
        String workerSchedule = jdbc.queryForObject("select schedule_id from worker_schedule where project_id=? limit 1",
            String.class, project);
        // Written straight to the tables: making one through the API needs its origin registered in the settings.
        String profile = "cpf_sw_" + tag;
        String version = "cpv_sw_" + tag;
        jdbc.update("insert into connector_profile(profile_id,project_id,name,enabled,current_revision,version,created_by,"
            + "updated_by,created_at,updated_at) values (?,?,'API',true,1,0,?,?,now(),now())", profile, project, DEMO_OWNER, DEMO_OWNER);
        jdbc.update("insert into connector_profile_version(profile_version_id,profile_id,revision,base_origin,operations_json,"
            + "created_by,created_at) values (?,?,1,'https://api.example.com',cast(? as jsonb),?,now())", version, profile,
            "[{\"operationId\":\"read\",\"method\":\"GET\",\"relativePath\":\"/items\",\"successStatuses\":[200]}]",
            DEMO_OWNER);
        // Written straight to the table: the sweep only asks for it, and an outsider is turned away before the file is opened.
        String image = UUID.randomUUID().toString();
        jdbc.update("insert into drawing_image(image_id,project_id,workflow_id,storage_type,storage_key,file_name,"
            + "content_type,size_bytes,sha256,created_by) values (?,?,?,'local','drawing-images/none.png','plan.png',"
            + "'image/png',1,repeat('0',64),?)", image, project, workflow, DEMO_OWNER);
        return new Seeded(project, workflow, revision, profile, version, press, pressSchedule, workerSchedule, image);
    }

    private String item(String project, String code, String lotManaged) throws Exception {
        return owner(post("/items"), Map.of("projectId", project, "itemCode", code, "itemName", code, "itemType", "finished_good",
            "unitId", "unit_ea", "lotManageYn", lotManaged)).path("itemId").asText();
    }

    /** The demo owner's call, which must work: a seed row that is not made would quietly shrink the sweep. */
    private JsonNode owner(MockHttpServletRequestBuilder request, Object body) throws Exception {
        request.header("Authorization", bearer(DEMO_OWNER));
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsBytes(body));
        var response = mockMvc.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(200);
        return objectMapper.readTree(response.getContentAsString()).path("data");
    }

    private String bearer(String userId) {
        return "Bearer " + jwtProvider.generateAccessToken(userId);
    }
}
