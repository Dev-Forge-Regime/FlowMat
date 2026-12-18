package org.myweb.flowmat.domain.production.api.dto.response;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

public record WorkOrderResponse(
    String workOrderId,
    String projectId,
    String workflowId,
    String workOrderNumber,
    String workOrderTitle,
    String workOrderStatus,
    String priority,
    String targetItemId,
    BigDecimal targetQuantity,
    OffsetDateTime plannedStartAt,
    OffsetDateTime plannedEndAt,
    OffsetDateTime actualStartAt,
    OffsetDateTime actualEndAt,
    String instruction,
    String assignedTo,
    String approvedBy,
    OffsetDateTime approvedAt,
    /** Sum of actual output from finished physical production runs started against this order. */
    BigDecimal producedQuantity,
    int runCount,
    String bomId,
    String instructionUrl,
    String equipmentId,
    /** Optional BOM materials the order takes, by item (ADR-033); empty for none. */
    List<String> optionalItemIds,
    /** The published revision its runs start on; null for the latest (ADR-043 decision 7). */
    String workflowRevisionId,
    /** The date the order is promised for; null when none is agreed (MES-1). */
    LocalDate dueDate,
    /** Goes one up with every change; send it back as {@code expectedVersion} on an edit. */
    long version
) {
}
