package org.myweb.flowmat.domain.sales.application.publicapi;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.Map;

/** What price reductions have taken off shipped lines after they were billed, in supply amounts; implemented by billing. */
public interface ShipmentAllowanceSource {
    /** By shipment line id; lines with none are left out. The caller has checked who may read the project. */
    Map<String, BigDecimal> allowances(String projectId, Collection<String> shipmentLineIds);
}
