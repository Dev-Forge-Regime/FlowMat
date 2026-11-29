package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import java.time.LocalDate;
import java.util.List;

/**
 * A quote, sent whole (docs/architecture/adr/ADR-053-sales-orders.md decisions 2-4).
 *
 * @param projectId       only when adding
 * @param partnerId       an active customer of the project
 * @param dueDate         on or after the order date; empty when not agreed
 * @param expectedVersion only when changing: the version the editor loaded
 */
public record SalesOrderRequest(String projectId, String partnerId, String customerReference, LocalDate orderDate, LocalDate dueDate,
                                String note, List<SalesOrderLineRequest> lines,
                                @JsonDeserialize(using = VersionDeserializer.class) Long expectedVersion) {
}
