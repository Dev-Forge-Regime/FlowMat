package org.myweb.flowmat.domain.project.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.lang.reflect.Field;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.IntegrationTestSupport;
import org.myweb.flowmat.architecture.ModuleCatalog;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.springframework.aop.support.AopUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.test.util.AopTestUtils;

/** That the check of docs/architecture/adr/ADR-124-erp-moved-mark.md is where every ERP write passes. */
class ErpMoveCoverageTest extends IntegrationTestSupport {
    private static final Pattern MODULE = Pattern.compile("modules/(\\w+)/");

    @Autowired private ApplicationContext context;
    @Autowired private ErpWriteNet net;

    @Test
    void theErpIsTheModulesBoundForItsRepository() {
        assertThat(ErpModules.NAMES).containsExactlyInAnyOrderElementsOf(ModuleCatalog.load().backendModules().stream()
            .filter(module -> "Dev-Forge-Regime/flowmat-erp".equals(module.get("candidate_repository")))
            .map(ModuleCatalog::id).toList());
    }

    @Test
    void everyErpClassIsGivenTheAccessThatRefusesAndNoOtherIs() throws IllegalAccessException {
        Map<String, String> wrong = new TreeMap<>();
        int erp = 0;
        for (String name : context.getBeanDefinitionNames()) {
            if (!context.isSingleton(name)) continue;
            Object bean = AopTestUtils.getTargetObject(context.getBean(name));
            Class<?> type = AopUtils.getTargetClass(bean);
            if (!type.getName().startsWith("org.myweb.flowmat.domain.")) continue;
            for (Field field : type.getDeclaredFields()) {
                if (!ProjectAccess.class.isAssignableFrom(field.getType())) continue;
                field.setAccessible(true);
                boolean refuses = field.get(bean) instanceof ErpProjectAccess;
                if (ErpModules.has(type.getName())) erp++;
                // ErpProjectAccess itself is no bean; what it wraps is not looked at here.
                if (refuses != ErpModules.has(type.getName())) wrong.put(type.getName(), field.getName());
            }
        }
        assertThat(wrong).isEmpty();
        assertThat(erp).as("ERP classes given the access").isGreaterThan(50);
    }

    /** SQL that does not go through Hibernate would pass the net by: the one ERP class that uses it takes locks. */
    @Test
    void erpRecordsAreWrittenThroughHibernateOnly() throws IOException {
        assertThat(net.tables()).contains("inventory_transaction", "item", "sales_order_line", "purchase_receipt", "customer_payment")
            .doesNotContain("unit_master", "work_order", "project");
        Pattern writesErp = Pattern.compile("(?i)(insert\\s+into|update|delete\\s+from|merge\\s+into|truncate)\\s+(" + String.join("|", net.tables()) + ")\\b");
        Set<String> inErp = new TreeSet<>();
        Set<String> elsewhere = new TreeSet<>();
        for (Path root : List.of(Path.of("modules"), Path.of("src", "main", "java"))) {
            try (Stream<Path> files = Files.walk(root)) {
                for (Path file : files.filter(path -> path.toString().endsWith(".java") && !path.toString().contains("build")).toList()) {
                    String source = Files.readString(file);
                    if (!source.contains("JdbcTemplate") && !source.contains("JdbcClient") && !source.contains("javax.sql.DataSource")
                        && !source.contains("StatelessSession")) continue;
                    Matcher module = MODULE.matcher(file.toString().replace('\\', '/'));
                    if (module.find() && ErpModules.NAMES.contains(module.group(1))) inErp.add(file.getFileName().toString());
                    else if (writesErp.matcher(source).find()) elsewhere.add(file.getFileName().toString());
                }
            }
        }
        assertThat(inErp).containsExactly("BomRevisionLock.java");
        assertThat(elsewhere).isEmpty();
    }
}
