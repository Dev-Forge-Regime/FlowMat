package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

/** A receipt on a recorded purchase invoice; at most one (ADR-058 decision 2). Removed when the invoice is cancelled. */
@Getter
@Setter
@Entity
@Table(name = "invoiced_receipt")
public class InvoicedReceipt {
    @Id
    private String receiptId;
    private String invoiceId;
    private String projectId;
}
