package org.myweb.flowmat.domain.project.application.publicapi;

import java.util.Map;
import java.util.Optional;

/**
 * The modules an edition turns on and the bounded contexts each one holds (docs/architecture/adr/ADR-059-editions.md decision 2).
 * Contexts in none of them (projects, items, stock, BOMs, inspections, notifications, connections) are always on.
 */
public enum EditionModule {
    ERP("ERP"),
    MES("MES"),
    FLOW("process flows");

    private static final Map<String, EditionModule> CONTEXTS = Map.of(
        "partner", ERP, "sales", ERP, "billing", ERP, "purchasing", ERP, "crm", ERP,
        "production", MES, "workforce", MES,
        "workflow", FLOW, "flowrun", FLOW, "rule", FLOW);

    private final String label;

    EditionModule(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }

    /** The module that holds this bounded context; empty for one that is always on. */
    public static Optional<EditionModule> of(String context) {
        return Optional.ofNullable(context == null ? null : CONTEXTS.get(context));
    }
}
