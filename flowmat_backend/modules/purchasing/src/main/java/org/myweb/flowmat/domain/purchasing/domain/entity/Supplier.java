package org.myweb.flowmat.domain.purchasing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/**
 * A supplier's purchasing terms (docs/architecture/adr/ADR-052-supplier-is-partner.md decision 2, V109, V144). The supplier is a
 * partner with the supplier role; this row, under the partner's id, keeps what only purchasing needs. The name, the contact
 * details and whether it is switched on are the partner's.
 */
@Getter
@Setter
@Entity
@Table(name = "supplier")
public class Supplier {
    /** The partner's id. */
    @Id
    private String supplierId;
    private String projectId;
    /** Days from ordering to arrival, 0-365; null when not known. */
    private Integer leadTimeDays;
    @Column(length = 500)
    private String note;
    /** One up with every change of these terms. */
    private long version;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
