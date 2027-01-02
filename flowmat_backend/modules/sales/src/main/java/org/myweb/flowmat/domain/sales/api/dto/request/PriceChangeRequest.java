package org.myweb.flowmat.domain.sales.api.dto.request;

import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import java.time.LocalDate;
import java.util.List;

/**
 * Many customer prices changed at once (docs/architecture/adr/ADR-128-price-changes.md).
 *
 * @param dryRun works the new prices out by the rule and saves nothing; otherwise the rows' own new prices are saved and there is
 *               no rule, so that sending it again raises nothing twice
 * @param from   the first order date the new prices hold on; today when null
 */
public record PriceChangeRequest(String projectId, boolean dryRun, LocalDate from, Rule rule, List<Row> rows) {

    /**
     * @param by    percent or amount
     * @param value what is added: 5, or -5 to lower
     * @param unit  what the result is rounded to: 0.01, 1, 10 or 100 won
     * @param round up, down or nearest
     */
    public record Rule(String by, String value, String unit, String round) {
    }

    /**
     * @param priceId   the customer's price for the item
     * @param version   only when saving: the version it was looked at with
     * @param now       only when saving: the price it was looked at with
     * @param unitPrice only when saving: the new price, worked out or typed
     */
    public record Row(String priceId, @JsonDeserialize(using = VersionDeserializer.class) Long version, String now, String unitPrice) {
    }
}
