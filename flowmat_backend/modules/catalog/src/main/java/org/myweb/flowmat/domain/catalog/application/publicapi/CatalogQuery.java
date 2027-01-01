package org.myweb.flowmat.domain.catalog.application.publicapi;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Catalog reads for other bounded contexts, which use this instead of the catalog repositories
 * (docs/architecture/adr/ADR-002-module-dependency.md). Add an operation only when a caller needs it.
 */
public interface CatalogQuery {

    /** The item if it exists, is not deleted and belongs to the project. */
    Optional<CatalogItemView> findProjectItem(String projectId, String itemId);

    /**
     * The item if it exists and is not deleted, whatever its project; for callers that answer "no such item" and
     * "item of another project" differently.
     */
    Optional<CatalogItemView> findActiveItem(String itemId);

    /**
     * Keeps the project's nondeleted item stable until the caller's transaction ends. The shared lock permits other
     * receipts, but an ongoing item write is a conflict rather than a wait. Requires an existing write transaction;
     * callers check access before taking the lock.
     */
    Optional<CatalogItemView> lockProjectItemForStock(String projectId, String itemId);

    /**
     * Keeps a project's nondeleted item stable while the caller saves a reference to it. Shares the row with other
     * references and receipts; an ongoing item write is a conflict without waiting. Requires the caller's write
     * transaction and prior project access check, and returns the freshly loaded item for the caller's validation.
     */
    Optional<CatalogItemView> lockProjectItemForReference(String projectId, String itemId);

    /** Whether a unit with this code exists, ignoring case. */
    boolean isKnownUnitCode(String unitCode);

    /** The type (e.g. mass, count) of the unit with this code, ignoring case; empty when no unit has the code. */
    Optional<String> findUnitType(String unitCode);

    /** Items by id, deleted ones included so old references still show a code; ids that do not exist are left out. */
    Map<String, CatalogItemView> findItems(Collection<String> itemIds);

    /**
     * The project's items with the text in their code or name, ignoring case; deleted ones included, as old references still show
     * them.
     */
    Set<String> findItemIdsByText(String projectId, String text);

    /** Items by id that are not deleted, whatever their project; ids that do not exist or are deleted are left out. */
    Map<String, CatalogItemView> findActiveItems(Collection<String> itemIds);

    /** The project's items that are not deleted, oldest first. */
    List<CatalogItemView> findProjectItems(String projectId);
}
