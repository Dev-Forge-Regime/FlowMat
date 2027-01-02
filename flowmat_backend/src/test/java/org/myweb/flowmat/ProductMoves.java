package org.myweb.flowmat;

import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.Table;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;

/** The mark that a project's ERP has moved (docs/architecture/adr/ADR-124-erp-moved-mark.md), as tests set it and look at what it keeps. */
final class ProductMoves {
    /** Part of every refusal of a marked project. */
    static final String REFUSAL = "새 ERP로 옮겼습니다";
    static final Set<String> ERP_MODULES = Set.of("catalog", "bom", "inventory", "purchasing", "partner", "sales", "billing");
    private static final Pattern MODULE = Pattern.compile("^org\\.myweb\\.flowmat\\.domain\\.(\\w+)\\.");

    private ProductMoves() {
    }

    static void moved(JdbcTemplate jdbc, String projectId) {
        jdbc.update("insert into project_product_move(project_id, product, moved_at, moved_by) values (?, 'erp', clock_timestamp(), 'test') "
            + "on conflict (project_id, product) do update set moved_at = clock_timestamp(), returned_at = null, returned_by = null", projectId);
    }

    static void returned(JdbcTemplate jdbc, String projectId) {
        jdbc.update("update project_product_move set returned_at = clock_timestamp(), returned_by = 'test' where project_id = ?", projectId);
    }

    static void forget(JdbcTemplate jdbc, String projectId) {
        jdbc.update("delete from project_product_move where project_id = ?", projectId);
    }

    static boolean isErp(Class<?> type) {
        Matcher matcher = MODULE.matcher(type.getName());
        return matcher.find() && ERP_MODULES.contains(matcher.group(1));
    }

    /** Every ERP table's rows and a checksum of them. The alerts are this project's: the sweep may change another's meanwhile. */
    static Map<String, String> erpRecords(JdbcTemplate jdbc, EntityManagerFactory factory, String projectId) {
        Map<String, String> found = new TreeMap<>();
        factory.getMetamodel().getEntities().stream().map(entity -> entity.getJavaType()).filter(ProductMoves::isErp).forEach(type -> {
            String table = type.getAnnotation(Table.class).name();
            String rows = table.equals("stock_alert") ? "(select * from stock_alert where project_id = '" + projectId + "')" : table;
            found.put(table, jdbc.queryForObject("select count(*) || ' ' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '') from "
                + rows + " t", String.class));
        });
        return found;
    }
}
