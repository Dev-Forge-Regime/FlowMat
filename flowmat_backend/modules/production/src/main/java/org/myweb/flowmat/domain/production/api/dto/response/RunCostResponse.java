package org.myweb.flowmat.domain.production.api.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogUnitCostView.CostBasis;

/** Input cost computed from recordings and unit-price history, never an authoritative stored amount. */
public record RunCostResponse(
    String productionRunId,
    BigDecimal materialCost,
    boolean costComplete,
    BigDecimal outputQuantity,
    BigDecimal costPerUnit,
    List<Line> lines,
    OffsetDateTime costBasisAt,
    CostBasis costBasis,
    boolean estimated,
    /**
     * Said only when the run took LOTs other runs made: APPLIED when those cost their run's unit cost, OWNER_ONLY when they are
     * shown at item prices because that unit cost holds labor, which only the project owner sees (ADR-025).
     */
    @JsonInclude(JsonInclude.Include.NON_NULL) String madeLotCosts
) {
    /** One input item in its item unit. Unknown prices are null, independently of historical certainty. */
    public record Line(String itemId, String itemCode, String itemName, BigDecimal quantity,
        String unit, BigDecimal unitCost, BigDecimal cost, CostBasis costBasis,
        /** ITEM_PRICE, MADE_RUN (the unit cost of the runs that made the LOTs taken) or MIXED (both, unitCost their average). */
        String costSource) {}

    public RunCostResponse withMadeLotCosts(String said) {
        return new RunCostResponse(productionRunId, materialCost, costComplete, outputQuantity, costPerUnit, lines, costBasisAt,
            costBasis, estimated, said);
    }
}
