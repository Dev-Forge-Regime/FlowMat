package org.myweb.flowmat.domain.sales.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;

/** A due date moved on a confirmed order (docs/architecture/adr/ADR-120-order-line-due-dates.md, V198). Never changed. */
@Getter
@Setter
@Entity
@Table(name = "sales_order_date_change")
public class SalesOrderDateChange {
    @Id
    private String changeId;
    private String projectId;
    private String salesOrderId;
    /** Empty for the order's own date. */
    private String lineId;
    private LocalDate previousDate;
    /** Empty when the date was taken away: a line then follows the order's. */
    private LocalDate dueDate;
    @Column(length = 500)
    private String reason;
    private String changedBy;
    private OffsetDateTime changedAt;
}
