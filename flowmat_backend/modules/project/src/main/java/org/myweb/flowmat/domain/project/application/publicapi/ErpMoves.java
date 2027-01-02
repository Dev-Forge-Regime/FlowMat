package org.myweb.flowmat.domain.project.application.publicapi;

import java.util.Set;

/**
 * Whether a project's ERP is still kept in FlowMat or has moved to its own service (docs/architecture/adr/ADR-124-erp-moved-mark.md).
 * ERP modules need not call {@link #requireErpHere}: the {@link ProjectAccess} they are given does, and what goes round it is
 * refused when it is written.
 */
public interface ErpMoves {

    /**
     * Refuses with 409 when the project's ERP has moved, and otherwise keeps it from moving until the current transaction, which
     * must be one that writes, ends. The lock and the mark are read once per transaction and project.
     */
    void requireErpHere(String projectId);

    /**
     * Whether the current transaction passed {@link #requireErpHere} for some project, so that a command that would have to look its
     * project up first need not. What it writes is checked against its own project again when it is written.
     */
    boolean checkedInThisTransaction();

    /** The projects whose ERP has moved, for scheduled work to leave out. */
    Set<String> movedProjects();
}
