package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * V167 gives existing purchase orders their supplier's partner id (ERP-1, docs/domain/purchasing.md PO20a), on a private
 * Testcontainers schema with rows as V166 left them: filled only where exactly one partner of the same project has the order's
 * name, ignoring case and the spaces around it; two such partners, or none in the project, leave it empty. Names stay.
 */
class PurchaseOrderSupplierMigrationIntegrationTest extends IntegrationTestSupport {
    private static final Timestamp MADE = Timestamp.from(Instant.parse("2026-12-01T09:00:00Z"));

    @Test
    void ordersGetTheirSuppliersIdOnlyWhereOnePartnerHasTheName() {
        String schema = "po_supplier_" + UUID.randomUUID().toString().replace("-", "");
        JdbcTemplate jdbc = jdbc(schema);
        try {
            flyway(schema, "166").migrate();
            jdbc.update("insert into project(project_id,project_name,owner_id) values('p','Orders fixture','buyer-1')");
            jdbc.update("insert into project(project_id,project_name,owner_id) values('q','Other fixture','buyer-1')");
            partner(jdbc, "mill", "p", "Mill Co");
            // Two partners differ only in a space before the name, so both have it once spaces and case are set aside.
            partner(jdbc, "acme-1", "p", "Acme");
            partner(jdbc, "acme-2", "p", " acme");
            // Of another project only.
            partner(jdbc, "salt", "q", "Salt Works");
            order(jdbc, "po-one", "p", "PO-0001", " MILL co ");
            order(jdbc, "po-two", "p", "PO-0002", "ACME");
            order(jdbc, "po-none", "p", "PO-0003", "Nobody");
            order(jdbc, "po-other", "p", "PO-0004", "Salt Works");
            order(jdbc, "po-q", "q", "PO-0001", "salt works");

            Flyway upgraded = flyway(schema, "167");
            assertEquals(1, upgraded.migrate().migrationsExecuted);

            assertEquals("mill", supplierId(jdbc, "po-one"));
            assertNull(supplierId(jdbc, "po-two"));
            assertNull(supplierId(jdbc, "po-none"));
            assertNull(supplierId(jdbc, "po-other"));
            assertEquals("salt", supplierId(jdbc, "po-q"));
            // The names stay as the orders were placed.
            assertEquals(" MILL co ", jdbc.queryForObject("select supplier_name from purchase_order where purchase_order_id = 'po-one'",
                String.class));

            upgraded.validate();
            assertEquals(0, upgraded.migrate().migrationsExecuted);
        } finally {
            drop(schema);
        }
    }

    private static void partner(JdbcTemplate jdbc, String id, String project, String name) {
        jdbc.update("insert into partner(partner_id,project_id,partner_name,customer_yn,supplier_yn,version,created_by,created_at) "
            + "values(?,?,?,'N','Y',0,'buyer-1',?)", id, project, name, MADE);
    }

    private static void order(JdbcTemplate jdbc, String id, String project, String number, String supplier) {
        jdbc.update("insert into purchase_order(purchase_order_id,project_id,order_number,supplier_name,status,created_by,created_at) "
            + "values(?,?,?,?,'ordered','buyer-1',?)", id, project, number, supplier, MADE);
    }

    private static String supplierId(JdbcTemplate jdbc, String order) {
        return jdbc.queryForObject("select supplier_id from purchase_order where purchase_order_id = ?", String.class, order);
    }

    private JdbcTemplate jdbc(String schema) {
        String url = POSTGRES.getJdbcUrl() + (POSTGRES.getJdbcUrl().contains("?") ? "&" : "?") + "currentSchema=" + schema;
        return new JdbcTemplate(new DriverManagerDataSource(url, POSTGRES.getUsername(), POSTGRES.getPassword()));
    }

    private Flyway flyway(String schema, String target) {
        return Flyway.configure().dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
            .schemas(schema).defaultSchema(schema).locations("classpath:db/migration").target(target).load();
    }

    private void drop(String schema) {
        assertTrue(schema.matches("po_supplier_[a-f0-9]{32}"));
        new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()))
            .execute("drop schema if exists " + schema + " cascade");
    }
}
