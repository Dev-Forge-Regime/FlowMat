package org.myweb.flowmat.architecture;

import static java.util.Map.entry;
import static org.assertj.core.api.Assertions.assertThat;

import com.tngtech.archunit.core.domain.JavaAccess;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaCodeUnit;
import com.tngtech.archunit.core.domain.JavaCodeUnitAccess;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import java.lang.reflect.Parameter;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

/**
 * A service that takes a project id checks the caller's access to that project (docs/operations/pilot-readiness.md P-6).
 * The read and write sweeps ({@code ProjectIsolationSweepIntegrationTest}, {@code ProjectWriteIsolationSweepIntegrationTest})
 * call the API and see the answer, but leave out the requests they cannot fill; this test reads the compiled code instead,
 * so it also sees the methods no request reaches yet.
 *
 * <p><b>What is checked.</b> Every public method of a Spring {@code @Service} or {@code @Component} under
 * {@code org.myweb.flowmat.domain} that takes a parameter named {@code projectId} (the build compiles with
 * {@code -parameters}), or an HTTP request body ({@code ..api.dto.request..}) with a {@code projectId} field. Internal value
 * types and entities that carry a project id are not counted: they are loaded after a check. Such a method must call a
 * project check, directly or through other methods:
 * {@code ProjectAccess}/{@code ProjectAccessService} {@code requireProjectReadAccess}, {@code requireProjectWriteAccess},
 * {@code requireProjectOwnerAccess}, {@code resolveCurrentUserRole}, {@code requireReadableProject},
 * {@code requireOwnedProject}, or {@code ProjectMemberQuery.canRead}/{@code canWrite} (the boolean form, which the caller
 * turns into a refusal or a filter).
 *
 * <p><b>How far calls are followed.</b> Every static call and method reference in production code, to any depth, across
 * classes and contexts. A call to an interface or abstract method counts when every implementation in production code
 * counts. Calls inside lambdas count for the enclosing method (ArchUnit gives them to it). Not followed:
 * reflection, Spring events from publisher to listener (a listener is an end of the walk below), and methods Spring calls
 * through its own interfaces ({@code ApplicationRunner} and the like), which count as uncalled. Not checked either: that the
 * check is on the same project id (no data flow), that it runs on every path (an {@code if} may skip it), or that it
 * runs before the data is read. The sweeps cover those at run time for the requests they reach.
 *
 * <p><b>Methods that do not check.</b> Each is listed in {@link #EXCEPTIONS} with a reason, and the reason is checked:
 * from the method, callers are followed upwards (through the interfaces it implements) until a caller that checks. Where
 * that walk ends says the reason: only checking callers ({@link Reason#CALLERS_CHECK}), also scheduled jobs with no
 * signed-in user or event listeners ({@link Reason#CALLERS_CHECK_OR_BACKGROUND}), or no caller at all ({@link Reason#UNUSED}). A walk that
 * reaches a controller method that does not check is a hole: it must be in {@link #KNOWN_HOLES} (none on 2026-12-18),
 * which is left for a person to fix, as changing access is high risk (AGENTS.md). Both lists have fixed sizes, so a new
 * method that does not check fails until someone reads it and adds it here, and an entry that is no longer needed fails
 * until it is removed.
 */
class ProjectAccessStructureTest {

    private static final String DOMAIN = "org.myweb.flowmat.domain.";
    private static final String PROJECT_ACCESS_SERVICE = DOMAIN + "project.application.ProjectAccessService";
    private static final String PROJECT_ACCESS = DOMAIN + "project.application.publicapi.ProjectAccess";
    private static final String PROJECT_MEMBER_QUERY = DOMAIN + "project.application.publicapi.ProjectMemberQuery";
    private static final Map<String, Set<String>> CHECKS = Map.of(
        PROJECT_ACCESS, Set.of("requireProjectReadAccess", "requireProjectWriteAccess", "requireProjectOwnerAccess",
            "resolveCurrentUserRole"),
        PROJECT_ACCESS_SERVICE, Set.of("requireProjectReadAccess", "requireProjectWriteAccess", "requireProjectOwnerAccess",
            "resolveCurrentUserRole", "requireReadableProject", "requireOwnedProject"),
        PROJECT_MEMBER_QUERY, Set.of("canRead", "canWrite"));

    /** Fewer than this many methods taking a project id means the selection broke (on 2026-12-18 there were 299). */
    private static final int MIN_METHODS_TAKING_A_PROJECT = 290;

    enum Reason {
        /** Every caller, followed upwards, checks the project first; no controller calls it without a check. */
        CALLERS_CHECK,
        /**
         * As above, and a scheduled job or an event listener calls it too: they run with no request and no signed-in user, for
         * the projects they work through.
         */
        CALLERS_CHECK_OR_BACKGROUND,
        /** Nothing in production code calls it, or only code nothing calls (an interface overload kept for other contexts). */
        UNUSED
    }

    private static final int EXCEPTION_COUNT = 112;

    /**
     * The methods taking a project id that do not check themselves, by {@code context.package.Class.method(ParameterTypes)}.
     * Grouped by the kind of method; the reason is checked as described on the class.
     */
    private static final Map<String, Reason> EXCEPTIONS = Map.ofEntries(
        // Another context's queries and commands (publicapi implementations and the ports a lower context declares): the
        // calling service checks the project first and passes the project id it checked, or the project of a row it read
        // under that check.
        entry("billing.application.CreditNoteService.checkCancel(String,String)", Reason.CALLERS_CHECK),
        entry("billing.application.CustomerOwed.owed(String,String)", Reason.CALLERS_CHECK),
        entry("billing.application.InvoicedShipmentGuard.checkCancel(String,String)", Reason.CALLERS_CHECK),
        entry("billing.application.ReturnCredits.checkChange(String,String,BigDecimal)", Reason.CALLERS_CHECK),
        entry("bom.application.BomServiceImpl.requirementsForRun(String,String,String,BigDecimal,LocalDate,Collection)", Reason.CALLERS_CHECK),
        entry("bom.application.BomStructureQueryImpl.approvedBomIdByItem(String,LocalDate)", Reason.CALLERS_CHECK),
        entry("bom.application.BomStructureQueryImpl.approvedChildren(String)", Reason.CALLERS_CHECK),
        entry("catalog.application.CatalogQueryImpl.findItemIdsByText(String,String)", Reason.CALLERS_CHECK),
        entry("catalog.application.CatalogQueryImpl.findProjectItem(String,String)", Reason.CALLERS_CHECK),
        entry("catalog.application.CatalogQueryImpl.findProjectItems(String)", Reason.CALLERS_CHECK),
        entry("catalog.application.CatalogQueryImpl.lockProjectItemForReference(String,String)", Reason.CALLERS_CHECK),
        entry("catalog.application.CatalogQueryImpl.lockProjectItemForStock(String,String)", Reason.CALLERS_CHECK),
        entry("catalog.application.CatalogUnitCostQueryImpl.findUnitCostsAt(String,Collection,OffsetDateTime)", Reason.CALLERS_CHECK),
        entry("equipment.application.EquipmentHourlyCostService.findHourlyCosts(String,Collection)", Reason.CALLERS_CHECK),
        entry("equipment.application.EquipmentHourlyCostService.findHourlyRate(String,String)", Reason.CALLERS_CHECK),
        entry("equipment.application.EquipmentHourlyCostService.findHourlyRateAt(String,String,OffsetDateTime)", Reason.CALLERS_CHECK),
        entry("equipment.application.EquipmentQueryImpl.findProjectEquipment(String,String)", Reason.CALLERS_CHECK),
        entry("equipment.application.EquipmentQueryImpl.findProjectEquipments(String)", Reason.CALLERS_CHECK),
        entry("catalog.application.ItemSetupAttributesService.forItems(String,Collection)", Reason.CALLERS_CHECK),
        entry("catalog.application.ItemDisposalCostService.findDisposalCostsAt(String,Collection,OffsetDateTime)", Reason.CALLERS_CHECK),
        entry("connector.application.ConnectorProfileService.requireOperation(String,String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.LotQueryImpl.findProjectLot(String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.StockPlaceQueryImpl.placeFor(String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.StockQueryImpl.quantityOnHandByItem(String)", Reason.CALLERS_CHECK),
        entry("inventory.application.StockRecordQueryImpl.findProjectStock(String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.StockViewQueryImpl.lockItemStock(String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.StockViewQueryImpl.projectStocks(String)", Reason.CALLERS_CHECK),
        entry("notification.application.NotificationCommandImpl.notifyAssignee(String,String,String,String,String,String,String,String)", Reason.CALLERS_CHECK),
        entry("notification.application.NotificationCommandImpl.tell(String,String,String,String,String,String,String)", Reason.CALLERS_CHECK),
        entry("partner.application.PartnerQueryImpl.billingDetails(String,String)", Reason.CALLERS_CHECK),
        entry("partner.application.PartnerQueryImpl.creditLimit(String,String)", Reason.CALLERS_CHECK),
        entry("partner.application.PartnerQueryImpl.find(String,String)", Reason.CALLERS_CHECK),
        entry("partner.application.PartnerQueryImpl.findByName(String,String)", Reason.CALLERS_CHECK),
        entry("partner.application.PartnerQueryImpl.keys(String)", Reason.CALLERS_CHECK),
        entry("partner.application.PartnerQueryImpl.paymentTermsDays(String)", Reason.CALLERS_CHECK),
        entry("partner.application.PartnerQueryImpl.list(String)", Reason.CALLERS_CHECK),
        entry("production.application.InventoryPickWorkOrders.findProjectWorkOrder(String,String)", Reason.CALLERS_CHECK),
        entry("production.application.ProductionRunQueryImpl.findProjectRun(String,String)", Reason.CALLERS_CHECK),
        entry("production.application.RunUnitCostQueryImpl.unitCosts(String,Collection)", Reason.CALLERS_CHECK),
        entry("production.application.SalesOrderProduction.findByOrderLines(String,Collection)", Reason.CALLERS_CHECK),
        entry("production.application.SalesOrderProduction.findOutputs(String,Collection)", Reason.CALLERS_CHECK),
        entry("production.application.SalesOrderProduction.unitCosts(String,Collection)", Reason.CALLERS_CHECK),
        entry("production.application.SalesWorkOrderStock.itemWork(String,String,LocalDate)", Reason.CALLERS_CHECK),
        entry("production.application.SalesPlanDemandSource.find(String,String)", Reason.CALLERS_CHECK),
        entry("production.application.WorkOrderQueryImpl.findByDemand(String,String,Collection)", Reason.CALLERS_CHECK),
        entry("production.application.WorkOrderQueryImpl.findOutputs(String,Collection)", Reason.CALLERS_CHECK),
        entry("production.application.WorkOrderQueryImpl.findProjectWorkOrder(String,String)", Reason.CALLERS_CHECK),
        entry("purchasing.application.ComingPurchaseQueryImpl.coming(String,String)", Reason.CALLERS_CHECK),
        entry("purchasing.application.ExtraCostQueryImpl.costs(String)", Reason.CALLERS_CHECK),
        entry("purchasing.application.LatePurchaseQueryImpl.late(String,LocalDate)", Reason.CALLERS_CHECK),
        entry("purchasing.application.OpenPurchaseQueryImpl.openLines(String)", Reason.CALLERS_CHECK),
        entry("purchasing.application.PurchaseCreditQueryImpl.creditsFrom(String,String,String)", Reason.CALLERS_CHECK),
        entry("purchasing.application.PurchaseCreditQueryImpl.find(String,Collection)", Reason.CALLERS_CHECK),
        entry("purchasing.application.PurchaseReceiptQueryImpl.find(String,Collection)", Reason.CALLERS_CHECK),
        entry("purchasing.application.PurchaseReceiptQueryImpl.receivedFrom(String,String,String)", Reason.CALLERS_CHECK),
        entry("purchasing.application.PurchaseSupplyQueryImpl.onOrder(String)", Reason.CALLERS_CHECK),
        entry("purchasing.application.PurchasesForOrdersImpl.find(String,Collection)", Reason.CALLERS_CHECK),
        entry("purchasing.application.PurchasesForOrdersImpl.supply(String,LocalDate)", Reason.CALLERS_CHECK),
        entry("purchasing.application.PurchasesForOrdersImpl.usualSuppliers(String,Collection)", Reason.CALLERS_CHECK),
        entry("quality.application.LotReceiptChecksImpl.checkedItems(String)", Reason.CALLERS_CHECK),
        entry("quality.application.NonconformityQueryImpl.findProjectNcr(String,String)", Reason.CALLERS_CHECK),
        entry("quality.application.PurchaseReturnNcrs.findProjectNcr(String,String)", Reason.CALLERS_CHECK),
        entry("sales.application.OrderLineDemandQueryImpl.findOpen(String,String)", Reason.CALLERS_CHECK),
        entry("sales.application.SalesDueQueryImpl.ordersDue(String,LocalDate)", Reason.CALLERS_CHECK),
        entry("sales.application.SalesDueQueryImpl.ordersLeft(String)", Reason.CALLERS_CHECK),
        entry("sales.application.SalesDueQueryImpl.shippedIds(String)", Reason.CALLERS_CHECK),
        entry("sales.application.SalesOrderQueryImpl.find(String,String)", Reason.CALLERS_CHECK),
        entry("sales.application.SalesReturnQueryImpl.find(String,Collection)", Reason.CALLERS_CHECK),
        entry("sales.application.SalesReturnQueryImpl.ofShipments(String,Collection)", Reason.CALLERS_CHECK),
        entry("sales.application.SalesShipmentQueryImpl.find(String,Collection)", Reason.CALLERS_CHECK),
        entry("sales.application.SalesShipmentQueryImpl.shippedTo(String,String)", Reason.CALLERS_CHECK),
        entry("workflow.application.WorkflowProductionQueryImpl.projectWorkflows(String)", Reason.CALLERS_CHECK),
        entry("workforce.application.WorkerAttendancePayService.paidDays(String,String,LocalDate,LocalDate)", Reason.CALLERS_CHECK),
        entry("workforce.application.WorkerAttendancePayService.premiumSpans(String,String,LocalDate,LocalDate)", Reason.CALLERS_CHECK),
        entry("workforce.application.WorkerAttendanceService.attendedMinutes(String,String,LocalDate,LocalDate)", Reason.CALLERS_CHECK),
        entry("workforce.application.WorkerCalendarService.workingHours(String,Collection,OffsetDateTime,OffsetDateTime)", Reason.CALLERS_CHECK),
        entry("workforce.application.WorkerLaborRateService.rates(String,Collection)", Reason.CALLERS_CHECK),
        // Helpers inside a context (locks, guards, lookups) that a checking service of the same context calls after its check.
        entry("bom.application.BomRevisionLock.lockItem(String,String)", Reason.CALLERS_CHECK),
        entry("bom.application.BomRevisionLock.lockProject(String)", Reason.CALLERS_CHECK),
        entry("bom.application.BomServiceImpl.requirementsBatch(String)", Reason.CALLERS_CHECK),
        entry("connector.application.ConnectorTargetPolicy.validateProfile(String,String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.InventoryCatalogReferences.lockItemForStock(String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.LotServiceImpl.recordTrace(String,String,String,String,String,BigDecimal,BigDecimal,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.LotServiceImpl.requireLotForStock(String,String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.StorageConditionGuard.check(String,String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.StorageLocationService.locationCheck(String)", Reason.CALLERS_CHECK),
        entry("inventory.application.StorageLocationService.resolveForStock(String,String)", Reason.CALLERS_CHECK),
        entry("inventory.application.StorageLocationService.within(String,String)", Reason.CALLERS_CHECK),
        entry("production.application.UsableStock.byItem(String,Collection)", Reason.CALLERS_CHECK),
        entry("production.application.WorkflowEquipmentCheck.exists(String,String)", Reason.CALLERS_CHECK),
        entry("purchasing.application.SupplierService.choose(String,String)", Reason.CALLERS_CHECK),
        entry("purchasing.application.SupplierService.chooseById(String,String)", Reason.CALLERS_CHECK),
        entry("workflow.application.ProcessExecutionBindingService.snapshotBindings(String,List,List)", Reason.CALLERS_CHECK),
        entry("workforce.application.LaborPremiumService.inForce(String,String)", Reason.CALLERS_CHECK),
        // The project context's own lookups: membership (the check itself and the lists notifications are sent to), the
        // project's calendar and organization, and the workflow count kept on the project, all called after the caller's check.
        // Only ever refuses: whether the project's ERP is still here, after the access check or as Hibernate writes the record (ADR-124).
        entry("project.application.ErpWriteGate.requireErpHere(String)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectCalendarService.date(String,Instant)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectCalendarService.today(String)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectDirectoryService.moduleOn(String,EditionModule)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectDirectoryService.organizationOf(String)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectMemberQueryImpl.canRead(String,String)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectMemberQueryImpl.canWrite(String,String)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectMemberQueryImpl.isActiveMember(String,String)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectMemberQueryImpl.ownerOf(String)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectMemberQueryImpl.readers(String)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectWorkflowCommandImpl.workflowAdded(String,String)", Reason.CALLERS_CHECK),
        entry("project.application.ProjectWorkflowCommandImpl.workflowRemoved(String,String)", Reason.CALLERS_CHECK),
        // The project calendar and working time: also asked by FlowRunTimeoutWatcher.sweep, which works through due runs with
        // no signed-in user.
        entry("project.application.HolidayService.holidays(String,LocalDate,LocalDate)", Reason.CALLERS_CHECK_OR_BACKGROUND),
        entry("project.application.ProjectCalendarService.zone(String)", Reason.CALLERS_CHECK_OR_BACKGROUND),
        entry("workforce.application.WorkerCalendarService.workingTime(String,Collection,OffsetDateTime,OffsetDateTime)", Reason.CALLERS_CHECK_OR_BACKGROUND),
        // No production caller: BomQuery overloads kept for other contexts, and the purchasing approval limit read by nothing yet.
        entry("bom.application.BomServiceImpl.requirementsForRun(String,String,String,BigDecimal)", Reason.UNUSED),
        entry("bom.application.BomServiceImpl.requirementsForRun(String,String,String,BigDecimal,LocalDate)", Reason.UNUSED),
        entry("purchasing.application.PurchaseSettingService.approvalLimit(String)", Reason.UNUSED)
    );

    private static final int KNOWN_HOLE_COUNT = 0;

    /** Methods a controller reaches without a project check, left for a person to fix: method to the API it is under. */
    private static final Map<String, String> KNOWN_HOLES = Map.of();

    private static final JavaClasses CLASSES = new ClassFileImporter()
        .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
        .importPackages("org.myweb.flowmat");

    @Test
    void servicesTakingAProjectIdCheckAccessOrAreListed() {
        Graph graph = new Graph(CLASSES);
        List<JavaMethod> methods = methodsTakingAProject();
        assertThat(methods.size()).as("methods taking a project id").isGreaterThanOrEqualTo(MIN_METHODS_TAKING_A_PROJECT);

        Map<String, String> unlisted = new TreeMap<>();
        Map<String, String> wrongReason = new TreeMap<>();
        Map<String, String> holes = new TreeMap<>();
        Set<String> notChecking = new TreeSet<>();
        for (JavaMethod method : methods) {
            if (graph.checks(method)) {
                continue;
            }
            String key = key(method);
            notChecking.add(key);
            Walk walk = graph.walkUp(method);
            if (!walk.uncheckedControllers.isEmpty()) {
                holes.put(key, String.join(", ", walk.uncheckedControllers));
                continue;
            }
            Reason reason = walk.reason();
            Reason listed = EXCEPTIONS.get(key);
            if (listed == null) {
                unlisted.put(key, reason + " (from " + String.join(", ", walk.ends()) + ")");
            } else if (listed != reason) {
                wrongReason.put(key, "listed " + listed + ", is " + reason + " (from " + String.join(", ", walk.ends()) + ")");
            }
        }
        Set<String> stale = new TreeSet<>(EXCEPTIONS.keySet());
        stale.removeAll(notChecking);
        Set<String> staleHoles = new TreeSet<>(KNOWN_HOLES.keySet());
        staleHoles.removeAll(holes.keySet());
        Map<String, String> newHoles = new TreeMap<>(holes);
        newHoles.keySet().removeAll(KNOWN_HOLES.keySet());

        assertThat(newHoles).as("methods a controller reaches without a project check (a hole: fix it, or list it in"
            + " KNOWN_HOLES for a person to fix)").isEmpty();
        assertThat(unlisted).as("methods taking a project id that call no project check; check access, or read every"
            + " caller and list the method in EXCEPTIONS with this reason").isEmpty();
        assertThat(wrongReason).as("EXCEPTIONS whose reason no longer holds").isEmpty();
        assertThat(stale).as("EXCEPTIONS that now check or are gone; remove them").isEmpty();
        assertThat(staleHoles).as("KNOWN_HOLES that are fixed or gone; remove them").isEmpty();
        assertThat(EXCEPTIONS).as("EXCEPTIONS; change EXCEPTION_COUNT only after reading the methods").hasSize(EXCEPTION_COUNT);
        assertThat(KNOWN_HOLES).as("KNOWN_HOLES").hasSize(KNOWN_HOLE_COUNT);
    }

    /** The check sees parameter names; without {@code -parameters} every method would quietly drop out. */
    @Test
    void parameterNamesAreCompiledIn() throws Exception {
        Parameter parameter = Class.forName(PROJECT_ACCESS).getMethod("requireProjectReadAccess", String.class)
            .getParameters()[0];
        assertThat(parameter.isNamePresent()).isTrue();
        assertThat(parameter.getName()).isEqualTo("projectId");
    }

    private static List<JavaMethod> methodsTakingAProject() {
        List<JavaMethod> methods = new ArrayList<>();
        for (JavaClass owner : CLASSES) {
            if (!owner.getPackageName().startsWith(DOMAIN) || owner.getName().equals(PROJECT_ACCESS_SERVICE)
                || !(owner.isAnnotatedWith("org.springframework.stereotype.Service")
                    || owner.isAnnotatedWith("org.springframework.stereotype.Component"))) {
                continue;
            }
            for (JavaMethod method : owner.getMethods()) {
                Set<JavaModifier> modifiers = method.getModifiers();
                if (modifiers.contains(JavaModifier.PUBLIC) && !modifiers.contains(JavaModifier.STATIC)
                    && !modifiers.contains(JavaModifier.SYNTHETIC) && !modifiers.contains(JavaModifier.BRIDGE)
                    && takesAProject(method)) {
                    methods.add(method);
                }
            }
        }
        return methods;
    }

    private static boolean takesAProject(JavaMethod method) {
        if (Arrays.stream(method.reflect().getParameters()).anyMatch(parameter -> parameter.getName().equals("projectId"))) {
            return true;
        }
        return method.getRawParameterTypes().stream().anyMatch(type -> type.getPackageName().startsWith(DOMAIN)
            && type.getPackageName().contains(".api.dto.request")
            && type.getAllFields().stream().anyMatch(field -> field.getName().equals("projectId")
                && !field.getModifiers().contains(JavaModifier.STATIC)));
    }

    /** {@code bom.application.BomServiceImpl.requirementsBatch(String)}. */
    private static String key(JavaCodeUnit unit) {
        return unit.getOwner().getName().substring(DOMAIN.length()) + "." + unit.getName() + "("
            + unit.getRawParameterTypes().stream().map(JavaClass::getSimpleName).collect(Collectors.joining(",")) + ")";
    }

    private static String shortName(JavaCodeUnit unit) {
        String owner = unit.getOwner().getName();
        return owner.substring(owner.lastIndexOf('.') + 1) + "." + unit.getName();
    }

    /** Where a walk up the callers of one method ended. */
    private static final class Walk {
        final Set<String> checkingCallers = new TreeSet<>();
        final Set<String> scheduled = new TreeSet<>();
        final Set<String> uncalled = new TreeSet<>();
        final Set<String> uncheckedControllers = new TreeSet<>();
        boolean noCallers;

        Reason reason() {
            if (noCallers || (checkingCallers.isEmpty() && scheduled.isEmpty())) {
                return Reason.UNUSED;
            }
            return scheduled.isEmpty() ? Reason.CALLERS_CHECK : Reason.CALLERS_CHECK_OR_BACKGROUND;
        }

        List<String> ends() {
            List<String> ends = new ArrayList<>();
            scheduled.forEach(end -> ends.add("scheduled " + end));
            uncalled.forEach(end -> ends.add("uncalled " + end));
            checkingCallers.stream().limit(3).forEach(end -> ends.add("checked " + end));
            if (checkingCallers.size() > 3) {
                ends.add((checkingCallers.size() - 3) + " more checked");
            }
            return ends;
        }
    }

    /** The calls between production methods, and which of them reach a project check. */
    private static final class Graph {
        /** An interface or abstract method to the methods that implement it. */
        private final Map<JavaMethod, Set<JavaMethod>> implementations = new HashMap<>();
        /** A method to the interface and abstract methods it implements. */
        private final Map<JavaMethod, Set<JavaMethod>> implemented = new HashMap<>();
        private final Set<JavaCodeUnit> checking = new HashSet<>();

        Graph(JavaClasses classes) {
            List<JavaCodeUnit> units = new ArrayList<>();
            for (JavaClass owner : classes) {
                units.addAll(owner.getCodeUnits());
                if (owner.isInterface()) {
                    continue;
                }
                for (JavaMethod method : owner.getMethods()) {
                    String[] parameters = method.getRawParameterTypes().stream().map(JavaClass::getName).toArray(String[]::new);
                    List<JavaClass> supertypes = new ArrayList<>(owner.getAllRawInterfaces());
                    supertypes.addAll(owner.getAllRawSuperclasses());
                    for (JavaClass supertype : supertypes) {
                        supertype.tryGetMethod(method.getName(), parameters).ifPresent(declared -> {
                            implemented.computeIfAbsent(method, k -> new HashSet<>()).add(declared);
                            if (declared.getModifiers().contains(JavaModifier.ABSTRACT)) {
                                implementations.computeIfAbsent(declared, k -> new HashSet<>()).add(method);
                            }
                        });
                    }
                }
            }
            for (JavaClass owner : classes) {
                Set<String> names = CHECKS.get(owner.getName());
                if (names != null) {
                    owner.getMethods().stream().filter(method -> names.contains(method.getName())).forEach(checking::add);
                }
            }
            boolean grew = true;
            while (grew) {
                grew = false;
                for (JavaCodeUnit unit : units) {
                    if (!checking.contains(unit) && callsACheck(unit)) {
                        checking.add(unit);
                        grew = true;
                    }
                }
                for (Map.Entry<JavaMethod, Set<JavaMethod>> declared : implementations.entrySet()) {
                    if (!checking.contains(declared.getKey()) && checking.containsAll(declared.getValue())) {
                        checking.add(declared.getKey());
                        grew = true;
                    }
                }
            }
        }

        boolean checks(JavaCodeUnit unit) {
            return checking.contains(unit);
        }

        private boolean callsACheck(JavaCodeUnit unit) {
            List<JavaCodeUnitAccess<?>> accesses = new ArrayList<>(unit.getCallsFromSelf());
            accesses.addAll(unit.getMethodReferencesFromSelf());
            accesses.addAll(unit.getConstructorReferencesFromSelf());
            for (JavaCodeUnitAccess<?> access : accesses) {
                Optional<? extends JavaCodeUnit> target = access.getTarget().resolveMember();
                if (target.isPresent() && checking.contains(target.get())) {
                    return true;
                }
            }
            return false;
        }

        /** Callers of {@code method} upwards, stopping at callers that check and at controllers. */
        Walk walkUp(JavaMethod method) {
            Walk walk = new Walk();
            Deque<JavaCodeUnit> queue = new ArrayDeque<>(List.of(method));
            Set<JavaCodeUnit> seen = new HashSet<>(queue);
            while (!queue.isEmpty()) {
                JavaCodeUnit unit = queue.poll();
                Set<JavaCodeUnit> callers = callers(unit);
                if (callers.isEmpty()) {
                    if (unit == method) {
                        walk.noCallers = true;
                    } else if (unit.isAnnotatedWith("org.springframework.scheduling.annotation.Scheduled")) {
                        walk.scheduled.add(shortName(unit));
                    } else if (unit.getAnnotations().stream().anyMatch(annotation ->
                        annotation.getRawType().getSimpleName().endsWith("EventListener"))) {
                        walk.scheduled.add("listener " + shortName(unit));
                    } else {
                        walk.uncalled.add(shortName(unit));
                    }
                }
                for (JavaCodeUnit caller : callers) {
                    if (checking.contains(caller)) {
                        walk.checkingCallers.add(shortName(caller));
                    } else if (caller.getOwner().isAnnotatedWith("org.springframework.web.bind.annotation.RestController")
                        || caller.getOwner().isAnnotatedWith("org.springframework.stereotype.Controller")) {
                        walk.uncheckedControllers.add(shortName(caller));
                    } else if (seen.add(caller)) {
                        queue.add(caller);
                    }
                }
            }
            return walk;
        }

        private Set<JavaCodeUnit> callers(JavaCodeUnit unit) {
            Set<JavaCodeUnit> callers = new HashSet<>();
            for (JavaAccess<?> access : unit.getAccessesToSelf()) {
                callers.add(access.getOrigin());
            }
            if (unit instanceof JavaMethod method) {
                for (JavaMethod declared : implemented.getOrDefault(method, Set.of())) {
                    for (JavaAccess<?> access : declared.getAccessesToSelf()) {
                        callers.add(access.getOrigin());
                    }
                }
            }
            callers.remove(unit);
            return callers;
        }
    }
}
