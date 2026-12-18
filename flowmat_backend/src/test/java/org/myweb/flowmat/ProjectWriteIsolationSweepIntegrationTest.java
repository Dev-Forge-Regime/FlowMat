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
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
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
        Map.entry("PUT /processes/{processId}/executor", Map.of("expectedVersion", 0)),
        Map.entry("POST /workflows/{workflowId}/pack-nodes", Map.of("packId", "signal-processing", "nodeTypeId", "read-signal")),
        // effectiveTo must be present even when empty.
        Map.entry("POST /boms/{bomId}/effectivity", withNull(Map.of("effectiveFrom", LocalDate.now().toString()), "effectiveTo")),
        // Another product than the BOM's own, so the copy goes on to make the new BOM.
        Map.entry("POST /boms/{bomId}/copy", Map.of("targetItemId", "itm_sweep_other")),
        Map.entry("POST /customer-payments/bank-import", Map.of("projectId", DEMO_PROJECT, "rows", List.of())));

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
        "PUT /notification-subscriptions as viewer",
        "the caller's own subscription to a project they can read; NotificationSubscriptionService.set checks read access");

    /** Writes an outsider or a viewer can really make. Not fixed in a test change: a person decides (AGENTS.md, high risk). */
    private static final Map<String, String> KNOWN_HOLES = Map.of();

    /** The sizes of the three lists above when they were last read through; a list that grows past them fails. */
    private static final int CHECKED_EXCEPTION_COUNT = 2;
    private static final int VIEWER_MAY_COUNT = 4;
    private static final int KNOWN_HOLE_COUNT = 0;

    /**
     * Writes the sweep cannot fill (an id with no demo row, a value that is not an id, a file upload) or that are not
     * project data: 189 of 324 when this class runs alone (2026-12-18). Other tests only add rows, so it only shrinks.
     */
    private static final int MAX_LEFT_OUT = 189;

    /** Requests swept, each write once as outsider and once as viewer: 135 writes when this class runs alone (2026-12-18). */
    private static final int MIN_SWEPT = 270;

    /** Seeded by V2__seed_demo.sql. */
    private static final String DEMO_ITEM = "itm_demo_mix_output";

    private static final Pattern VARIABLE = Pattern.compile("\\{([A-Za-z0-9_]+)(?::[^}]*)?}");
    private static final List<RequestMethod> WRITES = List.of(RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH,
        RequestMethod.DELETE);

    @Autowired private MockMvc mockMvc;
    @Autowired private JwtProvider jwtProvider;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired @Qualifier("requestMappingHandlerMapping") private RequestMappingHandlerMapping mappings;

    private record Call(RequestMethod method, String pattern, HandlerMethod handler) {}

    @Test
    void neitherAnOutsiderNorAViewerWritesToThisProject() throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        String outsider = user("wiso-" + tag);
        String viewer = user("wview-" + tag);
        mockMvc.perform(post("/projects").header("Authorization", bearer(outsider)).contentType(MediaType.APPLICATION_JSON)
            .content(objectMapper.writeValueAsBytes(Map.of("projectName", "Outsider factory", "ownerId", outsider))));
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role,member_status,invited_by,joined_at) "
            + "values (?,?,?,'viewer','active',?,now())", "pm-wview-" + tag, DEMO_PROJECT, viewer, DEMO_OWNER);
        seedRows(tag);

        // Every write once per role. Deletes go last so that a delete that wrongly works cannot empty the rows the
        // other writes are filled from.
        Map<String, String> ids = new LinkedHashMap<>();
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
                MockHttpServletRequestBuilder request = write(call.method(), call.pattern(), call.handler(), ids, new StringBuilder())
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

    /** A user copied from the demo owner, so it can sign in, but a member of nothing. */
    private String user(String id) {
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        return id;
    }

    /** Rows of the kinds the seed lacks, as the read sweep makes them, so writes by their id are swept too. */
    private void seedRows(String tag) throws Exception {
        for (Map.Entry<String, Map<String, Object>> seed : Map.<String, Map<String, Object>>of(
            "/equipments", Map.of("projectId", DEMO_PROJECT, "equipmentCode", "WISO-" + tag, "equipmentName", "wiso",
                "equipmentType", "machine"),
            "/work-orders", Map.of("projectId", DEMO_PROJECT, "workOrderTitle", "wiso " + tag),
            "/lots", Map.of("projectId", DEMO_PROJECT, "itemId", DEMO_ITEM, "lotNo", "WISO-" + tag),
            "/boms", Map.of("projectId", DEMO_PROJECT, "targetItemId", DEMO_ITEM, "bomName", "wiso " + tag, "baseQuantity", 1,
                "baseUnit", "ea"),
            "/flow-rules", Map.of("projectId", DEMO_PROJECT, "targetType", "workflow", "targetId", DEMO_WORKFLOW,
                "ruleName", "wiso " + tag, "conditionExpression", "a > 1")).entrySet()) {
            mockMvc.perform(post(seed.getKey()).header("Authorization", bearer(DEMO_OWNER)).contentType(MediaType.APPLICATION_JSON)
                .content(objectMapper.writeValueAsBytes(seed.getValue())));
        }
    }

    /**
     * The write with every id in the path, the parameters and the body filled from the demo project, and the body's other
     * fields given the smallest value that passes bean validation; empty, with the reason in {@code why}, when it cannot be.
     */
    private Optional<MockHttpServletRequestBuilder> write(RequestMethod method, String pattern, HandlerMethod handler,
        Map<String, String> ids, StringBuilder why) throws Exception {
        StringBuilder path = new StringBuilder();
        Matcher matcher = VARIABLE.matcher(pattern);
        int at = 0;
        boolean hasProjectData = false;
        while (matcher.find()) {
            Optional<String> id = id(matcher.group(1), pattern, ids);
            if (id.isEmpty()) {
                why.append("path value it cannot fill: {").append(matcher.group(1)).append("}");
                return Optional.empty();
            }
            path.append(pattern, at, matcher.start()).append(id.get());
            at = matcher.end();
            hasProjectData = true;
        }
        path.append(pattern.substring(at));
        MockHttpServletRequestBuilder request = MockMvcRequestBuilders.request(HttpMethod.valueOf(method.name()), path.toString());
        boolean[] filled = {false};
        Object content = null;
        for (Parameter parameter : handler.getMethod().getParameters()) {
            if (parameter.getAnnotation(RequestPart.class) != null || MultipartFile.class.isAssignableFrom(parameter.getType())) {
                why.append("file upload (multipart)");
                return Optional.empty();
            }
            if (parameter.getAnnotation(RequestBody.class) != null) {
                content = body(parameter.getParameterizedType(), pattern, ids, filled, 0);
                continue;
            }
            RequestParam param = parameter.getAnnotation(RequestParam.class);
            if (param == null || parameter.getAnnotation(PathVariable.class) != null) continue;
            String name = !param.name().isEmpty() ? param.name() : !param.value().isEmpty() ? param.value() : parameter.getName();
            Optional<String> id = name.endsWith("Id") ? id(name, pattern, ids) : Optional.empty();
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
        if (content == null && method != RequestMethod.DELETE) content = Map.of();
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
    private Object body(Type type, String pattern, Map<String, String> ids, boolean[] filled, int depth) {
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
                Optional<String> id = id(name, pattern, ids);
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

    /**
     * A row of the demo project for an id named like {@code workOrderId}: the table whose primary key is
     * {@code work_order_id} (the path decides between tables that share the name).
     */
    private Optional<String> id(String name, String pattern, Map<String, String> ids) {
        String[] source = switch (name) {
            case "projectId" -> new String[] {null, DEMO_PROJECT};
            case "workflowId" -> new String[] {null, DEMO_WORKFLOW};
            case "processId", "fromProcessId", "toProcessId" -> new String[] {null, "prc_demo_input"};
            case "processIoId", "ioId" -> new String[] {null, "pio_demo_input_out"};
            case "connectionId" -> new String[] {null, "pcn_demo_input_to_mix"};
            case "itemId", "targetItemId" -> new String[] {null, DEMO_ITEM};
            case "userId" -> new String[] {null, DEMO_OWNER};
            case "bomId" -> new String[] {"bom_header", "bom_id"};
            case "lotId" -> new String[] {"lot_master", "lot_id"};
            case "ruleId" -> new String[] {"flow_rule", "rule_id"};
            case "revisionId" -> new String[] {"workflow_revision", "workflow_revision_id"};
            case "profileId" -> new String[] {"connector_profile", "profile_id"};
            case "jobId" -> new String[] {"integration_job", "job_id"};
            case "instructionId" -> new String[] {"work_instruction", "instruction_id"};
            case "planId" -> pattern.startsWith("/inventory-count-plans") ? new String[] {"inventory_count_plan", "plan_id"} : null;
            case "scheduleId" -> pattern.startsWith("/projects/") ? new String[] {"worker_schedule", "schedule_id"} : null;
            default -> guess(name);
        };
        if (source == null) return Optional.empty();
        if (source[0] == null) return Optional.of(source[1]);
        String key = source[0] + "." + source[1];
        if (!ids.containsKey(key)) ids.put(key, row(source[0], source[1]));
        return Optional.ofNullable(ids.get(key));
    }

    private static String[] guess(String name) {
        if (!name.endsWith("Id") || name.length() < 3) return null;
        String column = name.replaceAll("([a-z0-9])([A-Z])", "$1_$2").toLowerCase();
        return new String[] {column.substring(0, column.length() - 3), column};
    }

    /** One id from the table that belongs to the demo project (by its own project or its workflow's). */
    private String row(String table, String column) {
        List<String> columns = jdbc.queryForList("select column_name from information_schema.columns where table_schema='public' "
            + "and table_name=? and column_name in (?, 'project_id', 'workflow_id')", String.class, table, column);
        if (!columns.contains(column)) return null;
        String sql;
        if (columns.contains("project_id")) {
            sql = "select t." + column + "::text from " + table + " t where t.project_id = ? order by 1 limit 1";
        } else if (columns.contains("workflow_id")) {
            sql = "select t." + column + "::text from " + table + " t join workflow w on w.workflow_id = t.workflow_id "
                + "where w.project_id = ? order by 1 limit 1";
        } else {
            return null;
        }
        return jdbc.queryForList(sql, String.class, DEMO_PROJECT).stream().findFirst().orElse(null);
    }

    private String bearer(String userId) {
        return "Bearer " + jwtProvider.generateAccessToken(userId);
    }
}
