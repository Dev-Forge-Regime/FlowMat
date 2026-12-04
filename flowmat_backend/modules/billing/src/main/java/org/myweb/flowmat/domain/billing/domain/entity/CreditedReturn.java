package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

/** A return on an issued credit note; at most one (ADR-070 decision 3). Removed when the credit note is cancelled. */
@Getter
@Setter
@Entity
@Table(name = "credited_return")
public class CreditedReturn {
    @Id
    private String returnId;
    private String creditNoteId;
    private String projectId;
}
