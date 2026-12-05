package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** The account codes a project's journal export uses (ADR-061 decision 2, V153). */
@Getter
@Setter
@Entity
@Table(name = "accounting_profile")
public class AccountingProfile {
    @Id
    private String projectId;
    private String receivableAccount;
    private String revenueAccount;
    private String outputVatAccount;
    private String purchaseAccount;
    private String inputVatAccount;
    private String payableAccount;
    private String bankAccount;
    private String cashAccount;
    private String notesReceivableAccount;
    private String notesPayableAccount;
    /** 대손상각비(ADR-075); 있던 프로젝트는 835로 시작한다. */
    private String badDebtAccount;
    private long version;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
