package org.myweb.flowmat.domain.sales.application.publicapi;

import java.util.Optional;

/** Sales orders for the modules that act on them (shipping, planning; ADR-053 decision 6). No access check. */
public interface SalesOrderQuery {

    /** The sales order with this id in this project; empty when there is none, or it belongs to another project. */
    Optional<SalesOrderView> find(String projectId, String salesOrderId);
}
