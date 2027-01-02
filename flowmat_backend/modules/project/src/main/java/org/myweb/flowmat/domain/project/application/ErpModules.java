package org.myweb.flowmat.domain.project.application;

import java.util.Set;

/** The modules that make up the ERP (modules.yml, the ones bound for flowmat-erp; ErpMoveCoverageTest compares the two). */
final class ErpModules {
    static final Set<String> NAMES = Set.of("catalog", "bom", "inventory", "purchasing", "partner", "sales", "billing");
    private static final String CONTEXTS = "org.myweb.flowmat.domain.";

    private ErpModules() {
    }

    static boolean has(String className) {
        if (!className.startsWith(CONTEXTS)) {
            return false;
        }
        int end = className.indexOf('.', CONTEXTS.length());
        return end > 0 && NAMES.contains(className.substring(CONTEXTS.length(), end));
    }
}
