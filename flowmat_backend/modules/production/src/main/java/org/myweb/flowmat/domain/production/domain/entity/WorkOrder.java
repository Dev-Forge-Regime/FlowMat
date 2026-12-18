package org.myweb.flowmat.domain.production.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import lombok.Getter;
import lombok.Setter;
import org.myweb.flowmat.global.common.CreatedUpdatedAuditEntity;

@Getter
@Setter
@Entity
@Table(name = "work_order")
public class WorkOrder extends CreatedUpdatedAuditEntity {

    @Id
    private String workOrderId;

    private String projectId;
    private String workflowId;
    /** The published revision the order is planned on; null takes the latest at run start (ADR-043 decision 7). */
    private String workflowRevisionId;
    private String bomId;
    private String workOrderNumber;
    private String workOrderTitle;
    /** Lowercase {@link org.myweb.flowmat.domain.production.domain.enums.WorkOrderStatus} code. */
    private String workOrderStatus;
    private String priority;
    private String targetItemId;

    @Column(precision = 14, scale = 4)
    private BigDecimal targetQuantity;

    private OffsetDateTime plannedStartAt;
    private OffsetDateTime plannedEndAt;
    /** The date the order is promised for, apart from its planned end; null when none is agreed (V168, MES-1). */
    private LocalDate dueDate;
    private OffsetDateTime actualStartAt;
    private OffsetDateTime actualEndAt;

    @Column(columnDefinition = "text")
    private String instruction;

    /** A link to the written work instruction (a PDF or any page), http or https only. V1 named the column for PDFs. */
    @Column(name = "pdf_url", length = 255)
    private String instructionUrl;

    @Column(length = 50)
    private String assignedTo;
    /** The equipment the order runs on (V32); readiness checks its time in the planned window. */
    private String equipmentId;
    /** What the order is made for, such as {@code sales_order_line} (V147, docs/architecture/adr/ADR-055-order-to-plan.md). */
    @Column(length = 30)
    private String demandType;
    /** The id of that demand in its own module; set with {@code demandType}. */
    @Column(length = 50)
    private String demandId;
    private String issuedBy;
    private OffsetDateTime issuedAt;
    private String approvedBy;
    private OffsetDateTime approvedAt;
    /** One up with every change made through the work order service; an edit on an older version is refused (V168). */
    private long version;
}
