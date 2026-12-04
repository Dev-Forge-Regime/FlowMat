package org.myweb.flowmat.domain.sales.application.publicapi;

import java.util.Collection;
import java.util.List;

/** Customer returns for billing's credit notes (docs/architecture/adr/ADR-070-sales-credit-notes.md). No access check. */
public interface SalesReturnQuery {

    /** The project's returns with these ids, cancelled ones too; ids that are not the project's are left out. */
    List<ReturnView> find(String projectId, Collection<String> returnIds);

    /** The project's returns of these shipments, cancelled ones too, oldest number first. */
    List<ReturnView> ofShipments(String projectId, Collection<String> shipmentIds);
}
