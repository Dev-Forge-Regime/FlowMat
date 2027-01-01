package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.sales.domain.entity.SalesPrice;
import org.myweb.flowmat.domain.sales.domain.entity.SalesPriceTier;
import org.myweb.flowmat.domain.sales.repository.SalesPriceRepository;
import org.myweb.flowmat.domain.sales.repository.SalesPriceTierRepository;
import org.springframework.stereotype.Component;

/**
 * What a customer's price list says for a line (docs/architecture/adr/ADR-109-sales-price-tiers.md decision 3): of the rows that
 * hold on the order date and start at or below the quantity, the one that starts highest; with none, the price that has neither
 * (ADR-072); with neither, nothing. The caller checks access.
 */
@Component
@RequiredArgsConstructor
class ListedPrices {
    private final SalesPriceRepository prices;
    private final SalesPriceTierRepository tiers;

    /** The customer's rows for these items, read once for all the lines of a quote. */
    Lookup of(String projectId, String partnerId, Collection<String> itemIds) {
        return new Lookup(
            tiers.findAllByProjectIdAndPartnerIdAndItemIdIn(projectId, partnerId, itemIds).stream()
                .collect(Collectors.groupingBy(SalesPriceTier::getItemId)),
            prices.findAllByProjectIdAndPartnerId(projectId, partnerId).stream()
                .collect(Collectors.toMap(SalesPrice::getItemId, SalesPrice::getUnitPrice)));
    }

    record Lookup(Map<String, List<SalesPriceTier>> tiers, Map<String, BigDecimal> base) {
        Optional<BigDecimal> price(String itemId, LocalDate day, BigDecimal quantity) {
            // Rows of one minimum do not overlap in time, so the highest minimum is one row.
            return tiers.getOrDefault(itemId, List.of()).stream()
                .filter(one -> one.holdsOn(day) && one.getMinQuantity().compareTo(quantity) <= 0)
                .max(Comparator.comparing(SalesPriceTier::getMinQuantity))
                .map(SalesPriceTier::getUnitPrice)
                .or(() -> Optional.ofNullable(base.get(itemId)));
        }
    }
}
