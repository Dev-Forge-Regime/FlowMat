package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * V144 moves the suppliers to the partner list (docs/architecture/adr/ADR-052-supplier-is-partner.md decision 7), on a private
 * Testcontainers schema with rows as V143 left them: a supplier named like a partner joins it, every other becomes a partner of
 * its own under its id, the contact text lands in the field it looks like, and the usual suppliers follow.
 */
class SupplierPartnerMigrationIntegrationTest extends IntegrationTestSupport {
    private static final Timestamp MADE = Timestamp.from(Instant.parse("2026-10-24T09:00:00Z"));
    private static final String LONG = "Ask for the warehouse manager before noon; the office forwards calls only on weekdays and the gate needs a pass";

    @Test
    void suppliersBecomePartnersAndTheirTermsAndUsualItemsFollow() {
        String schema = "supplier_partner_" + UUID.randomUUID().toString().replace("-", "");
        JdbcTemplate jdbc = jdbc(schema);
        try {
            flyway(schema, "143").migrate();
            seed(jdbc);

            Flyway upgraded = flyway(schema, "144");
            assertEquals(1, upgraded.migrate().migrationsExecuted);

            // A supplier named like a partner (ignoring case) joins it: an active one switches the supplier role on; its contact
            // fills only an empty field; its terms and usual items move to the partner's id.
            Map<String, Object> bakery = partner(jdbc, "partner-bakery");
            assertEquals("Y", bakery.get("supplier_yn"));
            assertEquals("Y", bakery.get("customer_yn"));
            assertEquals("Lee", bakery.get("contact_name"));
            assertEquals("orders@bakery.example", bakery.get("email"));
            assertEquals(3L, ((Number) bakery.get("version")).longValue());
            Map<String, Object> bakeryTerms = jdbc.queryForMap("select * from supplier where supplier_id = 'partner-bakery'");
            assertEquals(4, ((Number) bakeryTerms.get("lead_time_days")).intValue());
            assertEquals("Mon only", bakeryTerms.get("note"));
            assertEquals(3L, ((Number) bakeryTerms.get("version")).longValue());
            // A switched-off one leaves the role as it was.
            Map<String, Object> old = partner(jdbc, "partner-old");
            assertEquals("N", old.get("supplier_yn"));
            assertEquals("02-555-1234", old.get("phone"));

            // Every other supplier is a new partner under its own id, with the supplier role only.
            Map<String, Object> mill = partner(jdbc, "s-mill");
            assertEquals("Mill Co", mill.get("partner_name"));
            assertEquals("N", mill.get("customer_yn"));
            assertEquals("Y", mill.get("supplier_yn"));
            assertEquals("Y", mill.get("active_yn"));
            assertEquals("Kim", mill.get("contact_name"));
            assertEquals(0L, ((Number) mill.get("version")).longValue());
            assertEquals("buyer-1", mill.get("created_by"));
            assertEquals(MADE.toInstant(), ((Timestamp) mill.get("created_at")).toInstant());
            Map<String, Object> salt = partner(jdbc, "s-salt");
            assertEquals("N", salt.get("active_yn"));
            assertEquals("010 1234 5678", salt.get("phone"));
            assertNull(salt.get("contact_name"));
            assertEquals(LONG, partner(jdbc, "s-long").get("note"));
            Map<String, Object> none = partner(jdbc, "s-none");
            assertNull(none.get("contact_name"));
            assertNull(none.get("phone"));
            assertNull(none.get("email"));
            assertNull(none.get("note"));

            // Terms stay under the partners' ids; the usual suppliers point at them.
            assertEquals(List.of("orphan", "partner-bakery", "partner-old", "s-long", "s-mill", "s-none", "s-salt"),
                jdbc.queryForList("select supplier_id from supplier order by supplier_id", String.class));
            assertEquals(List.of("partner-bakery", "s-mill"),
                jdbc.queryForList("select supplier_id from supplier_item order by item_id", String.class));
            assertEquals(0, count(jdbc, "select count(*) from supplier s where s.supplier_id <> 'orphan' and not exists "
                + "(select 1 from partner p where p.partner_id = s.supplier_id and p.project_id = s.project_id)"));
            // A supplier of a project that no longer exists has nowhere to go; its terms stay as they were.
            assertEquals(0, count(jdbc, "select count(*) from partner where partner_id = 'orphan'"));
            // Two partners were there; four suppliers had no partner of their name.
            assertEquals(6, count(jdbc, "select count(*) from partner"));

            // The partner is the one place for the name, the contact and whether it is on.
            assertEquals(List.of("created_at", "created_by", "lead_time_days", "note", "project_id", "supplier_id", "updated_at",
                    "updated_by", "version"),
                jdbc.queryForList("select column_name from information_schema.columns where table_schema = ? and table_name = 'supplier' "
                    + "order by column_name", String.class, schema));

            upgraded.validate();
            assertEquals(0, upgraded.migrate().migrationsExecuted);
        } finally {
            drop(schema);
        }
    }

    private static void seed(JdbcTemplate jdbc) {
        jdbc.update("insert into project(project_id,project_name,owner_id) values('p','Supplier move fixture','buyer-1')");
        jdbc.update("insert into partner(partner_id,project_id,partner_name,customer_yn,supplier_yn,contact_name,version,created_by,created_at) "
            + "values('partner-bakery','p','Bakery','Y','N','Lee',2,'seller-1',?)", MADE);
        jdbc.update("insert into partner(partner_id,project_id,partner_name,customer_yn,supplier_yn,version,created_by,created_at) "
            + "values('partner-old','p','Old Shop','Y','N',0,'seller-1',?)", MADE);
        supplier(jdbc, "s-bakery", "p", "bakery", "orders@bakery.example", 4, "Mon only", "Y", 3);
        supplier(jdbc, "s-old", "p", "Old Shop", "02-555-1234", null, null, "N", 1);
        supplier(jdbc, "s-mill", "p", "Mill Co", "Kim", 5, null, "Y", 0);
        supplier(jdbc, "s-salt", "p", "Salt Works", "010 1234 5678", null, null, "N", 2);
        supplier(jdbc, "s-long", "p", "Long Notes", LONG, null, null, "Y", 0);
        supplier(jdbc, "s-none", "p", "No Contact", null, null, null, "Y", 0);
        supplier(jdbc, "orphan", "gone", "Orphan", "Somebody", null, null, "Y", 0);
        jdbc.update("insert into supplier_item(supplier_item_id,project_id,item_id,supplier_id,version,updated_by,updated_at) "
            + "values('si-1','p','i1','s-bakery',0,'buyer-1',?)", MADE);
        jdbc.update("insert into supplier_item(supplier_item_id,project_id,item_id,supplier_id,version,updated_by,updated_at) "
            + "values('si-2','p','i2','s-mill',0,'buyer-1',?)", MADE);
    }

    private static void supplier(JdbcTemplate jdbc, String id, String project, String name, String contact, Integer leadTime,
                                 String note, String active, long version) {
        jdbc.update("insert into supplier(supplier_id,project_id,supplier_name,contact,lead_time_days,note,active_yn,version,created_by,created_at) "
            + "values(?,?,?,?,?,?,?,?,'buyer-1',?)", id, project, name, contact, leadTime, note, active, version, MADE);
    }

    private static Map<String, Object> partner(JdbcTemplate jdbc, String id) {
        return jdbc.queryForMap("select * from partner where partner_id = ?", id);
    }

    private static int count(JdbcTemplate jdbc, String sql) {
        Integer found = jdbc.queryForObject(sql, Integer.class);
        return found == null ? 0 : found;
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
        assertTrue(schema.matches("supplier_partner_[a-f0-9]{32}"));
        new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()))
            .execute("drop schema if exists " + schema + " cascade");
    }
}
