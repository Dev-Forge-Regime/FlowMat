package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

/** A shipment on an issued invoice; at most one (ADR-056 decision 3). Removed when the invoice is cancelled. */
@Getter
@Setter
@Entity
@Table(name = "invoiced_shipment")
public class InvoicedShipment {
    @Id
    private String shipmentId;
    private String invoiceId;
    private String projectId;
}
