package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.api.dto.response.PurchaseItemPricesResponse;
import org.myweb.flowmat.domain.purchasing.api.dto.response.PurchaseItemPricesResponse.PricePoint;
import org.myweb.flowmat.domain.purchasing.api.dto.response.PurchaseItemPricesResponse.SupplierPrice;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierPurchaseSummaryResponse;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierPurchaseSummaryResponse.PricedItem;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCreditChangeRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCreditRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderDateChangeRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReceiptRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReturnRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What the purchase orders of a project say of its suppliers, worked out from every order when asked, so that no screen has to
 * read them all (docs/architecture/adr/ADR-103-list-paging.md). Each kind of row is read once for the project, without id lists.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class SupplierPurchaseService {

    private static final int MAX_DAYS = 3660;
    private static final int HISTORY = 10;

    private final PurchaseOrderRepository orders;
    private final PurchaseOrderLineRepository lines;
    private final PurchaseReceiptRepository receipts;
    private final PurchaseOrderDateChangeRepository changes;
    private final PurchaseReturnRepository returns;
    private final PurchaseCreditRepository credits;
    private final PurchaseCreditChangeRepository creditChanges;
    private final CatalogQuery catalog;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    /**
     * @param deliveryDays only deliveries of the last so many project days; all time when null or 0
     * @param spendDays    only orders placed in the last so many project days; all time when null or 0
     */
    public SupplierPurchaseSummaryResponse summary(String projectId, Integer deliveryDays, Integer spendDays) {
        String project = readable(projectId);
        LocalDate today = calendar.today(project);
        LocalDate deliveredSince = since(today, deliveryDays, "deliveryDays");
        LocalDate orderedSince = since(today, spendDays, "spendDays");
        // The latest change of a credit stands for it; without an amount it was withdrawn (PO52).
        Map<String, Boolean> kept = new LinkedHashMap<>();
        credits.findAllOfProject(project).forEach(one -> kept.put(one.getReturnId(), true));
        creditChanges.findAllOfProject(project).forEach(one -> kept.computeIfPresent(one.getReturnId(), (id, was) -> one.getAmount() != null));
        SupplierFigures figures = new SupplierFigures(orders.findAllByProjectIdOrderByCreatedAtDescPurchaseOrderIdDesc(project),
            lines.findAllOfProject(project), receipts.findAllOfProject(project), changes.findAllOfProject(project),
            returns.findAllOfProject(project), kept.entrySet().stream().filter(Map.Entry::getValue).map(Map.Entry::getKey).collect(Collectors.toSet()),
            calendar.zone(project));

        List<SupplierPurchaseSummaryResponse.Delivery> delivery = figures.delivery(today, deliveredSince);
        List<SupplierPurchaseSummaryResponse.Spend> spend = figures.spend(orderedSince);
        return new SupplierPurchaseSummaryResponse(
            !delivery.isEmpty() || deliveredSince != null && !figures.delivery(today, null).isEmpty(),
            !spend.isEmpty() || orderedSince != null && !figures.spend(null).isEmpty(),
            delivery, spend, figures.credits(), pricedItems(project));
    }

    /** The item's prices on orders placed (PO49); lines without a price say nothing. */
    public PurchaseItemPricesResponse prices(String projectId, String itemId) {
        String project = readable(projectId);
        String item = required(itemId, "itemId");
        ZoneId zone = calendar.zone(project);
        List<PricePoint> history = lines.findPrices(project, item, SupplierFigures.PLACED).stream()
            .map(one -> new PricePoint(one.getOrderedAt().atZoneSameInstant(zone).toLocalDate(), one.getSupplierName().trim(),
                one.getOrderNumber(), one.getUnitPrice()))
            .toList();
        Map<String, List<PricePoint>> bySupplier = history.stream()
            .collect(Collectors.groupingBy(one -> one.supplierName().toLowerCase(Locale.ROOT), LinkedHashMap::new, Collectors.toList()));
        List<SupplierPrice> suppliers = bySupplier.values().stream().map(theirs -> {
            PricePoint last = theirs.get(0);
            BigDecimal lowest = theirs.stream().map(PricePoint::unitPrice).min(Comparator.naturalOrder()).orElseThrow();
            return new SupplierPrice(last.supplierName(), last.unitPrice(), last.date(), last.orderNumber(), lowest, theirs.size());
        }).sorted(Comparator.comparing(SupplierPrice::lastPrice).thenComparing(SupplierPrice::supplierName, String.CASE_INSENSITIVE_ORDER)).toList();
        return new PurchaseItemPricesResponse(suppliers, history.stream().limit(HISTORY).toList());
    }

    /** The suppliers the project's orders already name, each once as its newest order writes it (PO10). */
    public List<String> names(String projectId) {
        Map<String, String> seen = new LinkedHashMap<>();
        orders.findSupplierNamesNewestFirst(readable(projectId)).stream().map(String::trim).filter(name -> !name.isEmpty())
            .forEach(name -> seen.putIfAbsent(name.toLowerCase(Locale.ROOT), name));
        return seen.values().stream().sorted(String.CASE_INSENSITIVE_ORDER).toList();
    }

    private List<PricedItem> pricedItems(String project) {
        Set<String> priced = Set.copyOf(lines.findPricedItemIds(project, SupplierFigures.PLACED));
        Map<String, CatalogItemView> items = priced.isEmpty() ? Map.of() : catalog.findItems(priced);
        return priced.stream().map(id -> new PricedItem(id, items.containsKey(id) ? items.get(id).itemCode() : id))
            .sorted(Comparator.comparing(PricedItem::itemCode, String.CASE_INSENSITIVE_ORDER).thenComparing(PricedItem::itemId)).toList();
    }

    private String readable(String projectId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        return project;
    }

    private static LocalDate since(LocalDate today, Integer days, String what) {
        if (days == null || days == 0) {
            return null;
        }
        if (days < 0 || days > MAX_DAYS) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, what + " must be between 0 and " + MAX_DAYS + ".");
        }
        return today.minusDays(days);
    }

    private static String required(String value, String what) {
        if (value == null || value.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, what + " is required.");
        }
        return value.trim();
    }
}
