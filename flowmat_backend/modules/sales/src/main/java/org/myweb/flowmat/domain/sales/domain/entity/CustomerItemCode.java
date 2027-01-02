package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/**
 * What a customer calls one of our items (docs/architecture/adr/ADR-119-customer-item-codes.md, V197); one per customer and item,
 * and a code names one item within a customer.
 */
@Getter
@Setter
@Entity
@Table(name = "customer_item_code")
public class CustomerItemCode {
    @Id
    private String codeId;
    private String projectId;
    private String partnerId;
    private String itemId;
    @Column(length = 50)
    private String customerItemCode;
    /** Empty when the customer uses our name. */
    @Column(length = 100)
    private String customerItemName;
    /** One up with every change; a change names the version it started from. */
    private long version;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
