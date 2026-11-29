package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** The company's own business details, one per project: the supplier on its invoices (ADR-056 decision 2, V148). */
@Getter
@Setter
@Entity
@Table(name = "billing_profile")
public class BillingProfile {
    @Id
    private String projectId;
    @Column(length = 100)
    private String companyName;
    /** Ten digits that pass the check digit. */
    @Column(length = 10)
    private String businessNumber;
    @Column(length = 50)
    private String representative;
    @Column(length = 200)
    private String address;
    @Column(length = 50)
    private String businessType;
    @Column(length = 50)
    private String businessItem;
    @Column(length = 100)
    private String email;
    private long version;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
