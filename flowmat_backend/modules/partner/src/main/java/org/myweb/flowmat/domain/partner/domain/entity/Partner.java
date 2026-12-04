package org.myweb.flowmat.domain.partner.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * A customer, a supplier or both of a project (docs/architecture/adr/ADR-051-partner.md, V143). Switched off, never deleted;
 * documents keep the partner's id and the name it had.
 */
@Getter
@Setter
@Entity
@Table(name = "partner")
public class Partner {
    @Id
    private String partnerId;
    private String projectId;
    /** Unique in the project, ignoring case, when given. */
    @Column(length = 30)
    private String partnerCode;
    /** Unique in the project, ignoring case. */
    @Column(length = 100)
    private String partnerName;
    @JdbcTypeCode(SqlTypes.CHAR)
    private String customerYn;
    @JdbcTypeCode(SqlTypes.CHAR)
    private String supplierYn;
    /** Ten digits that pass the check digit. */
    @Column(length = 10)
    private String businessNumber;
    @Column(length = 50)
    private String representative;
    @Column(length = 50)
    private String contactName;
    @Column(length = 30)
    private String phone;
    @Column(length = 100)
    private String email;
    @Column(length = 200)
    private String address;
    /** Days from an invoice to its payment, 0-365; null when not agreed. */
    private Integer paymentTermsDays;
    /** The most this customer may owe, in whole won (ADR-071); null when there is no limit. */
    private BigDecimal creditLimit;
    @Column(length = 500)
    private String note;
    @JdbcTypeCode(SqlTypes.CHAR)
    private String activeYn;
    /** One up with every change; an edit names the version it started from. */
    private long version;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String updatedBy;
    private OffsetDateTime updatedAt;

    public boolean isCustomer() {
        return "Y".equals(customerYn);
    }

    public boolean isSupplier() {
        return "Y".equals(supplierYn);
    }

    public boolean isActive() {
        return "Y".equals(activeYn);
    }
}
