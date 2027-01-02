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

/** Money expected to go out every month (docs/architecture/adr/ADR-122-company-expenses.md, V199), in whole won. */
@Getter
@Setter
@Entity
@Table(name = "expense_plan")
public class ExpensePlan {
    @Id
    private String expensePlanId;
    private String projectId;
    @Column(length = 100)
    private String planName;
    @Column(length = 20)
    private String category;
    private BigDecimal amount;
    /** 1 to 31; a shorter month pays on its last day. */
    private int dayOfMonth;
    @Column(length = 20)
    private String method;
    @Column(length = 100)
    private String payee;
    /** The first day of the first month it is paid in. */
    private LocalDate firstMonth;
    /** The first day of the last month; empty while it goes on. */
    private LocalDate lastMonth;
    /** One up with every change; a change names the version it started from. */
    private long version;
    private String createdBy;
    private OffsetDateTime createdAt;
    private String updatedBy;
    private OffsetDateTime updatedAt;
}
