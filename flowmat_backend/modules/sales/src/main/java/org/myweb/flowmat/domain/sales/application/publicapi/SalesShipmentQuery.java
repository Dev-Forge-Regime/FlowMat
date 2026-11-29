package org.myweb.flowmat.domain.sales.application.publicapi;

import java.util.Collection;
import java.util.List;

/** Shipments for billing (docs/architecture/adr/ADR-056-sales-invoices.md decision 3). No access check. */
public interface SalesShipmentQuery {

    /** The project's shipments with these ids, cancelled ones too; ids that are not the project's are left out. */
    List<ShipmentView> find(String projectId, Collection<String> shipmentIds);

    /** The project's shipments to this customer that are not cancelled, newest first. */
    List<ShipmentView> shippedTo(String projectId, String partnerId);
}
