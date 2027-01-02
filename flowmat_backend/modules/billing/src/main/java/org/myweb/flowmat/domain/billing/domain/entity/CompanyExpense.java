package org.myweb.flowmat.domain.billing.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** Money the company spent without an invoice (ADR-122, V199), in whole won. Recorded and cancelled, never changed. */
@Getter
@Setter
@Entity
@Table(name = "company_expense")
public class CompanyExpense {
    public static final String RECORDED = "recorded";
    public static final String CANCELLED = "cancelled";

    @Id
    private String expenseId;
    private String projectId;
    @Column(length = 20)
    private String expenseNumber;
    @Column(length = 100)
    private String requestId;
    @Column(length = 20)
    private String status;
    private LocalDate spentOn;
    @Column(length = 20)
    private String category;
    private BigDecimal amount;
    /** bank_transfer, cash, card or other. */
    @Column(length = 20)
    private String method;
    @Column(length = 100)
    private String payee;
    @Column(length = 500)
    private String note;
    /** The plan it is the real one of, and for which month; both empty for any other expense. */
    private String expensePlanId;
    private LocalDate planMonth;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String cancelledBy;
    private OffsetDateTime cancelledAt;
    @Column(length = 500)
    private String cancelReason;

    public boolean recorded() {
        return RECORDED.equals(status);
    }
}
