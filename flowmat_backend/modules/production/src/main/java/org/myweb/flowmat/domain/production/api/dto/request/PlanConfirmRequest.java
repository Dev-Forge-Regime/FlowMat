package org.myweb.flowmat.domain.production.api.dto.request;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.util.Map;

/**
 * Confirms a plan seen before (docs/architecture/adr/ADR-043-plan-backwards-from-a-target.md decision 7): the same target,
 * the {@code basis} that plan returned, and a {@code requestId} that makes sending it again safe. {@code supplierName} is
 * who the draft purchase order for shortages is to; needed only when something is short. {@code demand} is what the work
 * order is made for (docs/architecture/adr/ADR-055-order-to-plan.md).
 */
public record PlanConfirmRequest(
    @NotNull @Valid PlanPreviewRequest.Target target,
    @NotNull Basis basis,
    @NotBlank String requestId,
    String supplierName,
    Map<String, String> exclusiveChoices,
    /** What the work order is made for, such as a sales order line; none when left out (ADR-055 decision 2). */
    Demand demand
) {

    public PlanConfirmRequest(PlanPreviewRequest.Target target, Basis basis, String requestId, String supplierName,
                              Map<String, String> exclusiveChoices) {
        this(target, basis, requestId, supplierName, exclusiveChoices, null);
    }

    /** A demand by its type and its id in its own module. */
    public record Demand(String type, String id) {
    }

    public record Basis(@NotBlank String revisionId, Map<String, BigDecimal> available) {
    }
}
