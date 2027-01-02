package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.sales.api.dto.request.PriceChangeRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceTierRequest;
import org.myweb.flowmat.domain.sales.domain.entity.SalesPrice;
import org.myweb.flowmat.domain.sales.domain.entity.SalesPriceTier;
import org.myweb.flowmat.domain.sales.repository.SalesPriceRepository;
import org.myweb.flowmat.domain.sales.repository.SalesPriceTierRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.sheet.SheetResponse;
import org.myweb.flowmat.global.sheet.SheetRun;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Many customer prices changed at once, from today or a later day (docs/architecture/adr/ADR-128-price-changes.md). The rule works new
 * prices out only when they are looked at; what is saved are those prices, each from the version and price it was looked at with.
 */
@Service
public class PriceChangeService {
    private final SalesPriceService service;
    private final SalesPriceRepository prices;
    private final SalesPriceTierRepository tiers;
    private final PartnerQuery partners;
    private final CatalogQuery catalog;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final TransactionTemplate transaction;

    PriceChangeService(SalesPriceService service, SalesPriceRepository prices, SalesPriceTierRepository tiers, PartnerQuery partners,
                       CatalogQuery catalog, ProjectCalendarQuery calendar, ProjectAccess access, PlatformTransactionManager transactions) {
        this.service = service;
        this.prices = prices;
        this.tiers = tiers;
        this.partners = partners;
        this.catalog = catalog;
        this.calendar = calendar;
        this.access = access;
        this.transaction = new TransactionTemplate(transactions);
    }

    /** What a quote of today takes for any quantity: the price itself, or the one period price that took over from it. */
    private record InForce(BigDecimal unitPrice, long version, SalesPriceTier tier) {
    }

    /** What each price becomes; saved too when it is no dry run. A row's line is its place in the request, from 1. */
    public SheetResponse apply(PriceChangeRequest request) {
        if (request == null || request.projectId() == null || request.projectId().isBlank()) {
            throw bad("projectId is required.");
        }
        String project = request.projectId().trim();
        // In a transaction that may write, so that a project whose ERP has moved is refused as a whole (ADR-124).
        transaction.executeWithoutResult(status -> access.requireProjectWriteAccess(project));
        PriceRule rule = request.dryRun() ? PriceRule.of(request.rule()) : null;
        LocalDate today = calendar.today(project);
        LocalDate from = request.from() == null ? today : request.from();
        if (from.isBefore(today)) {
            throw bad("The new prices start today or later.");
        }
        List<PriceChangeRequest.Row> rows = SheetRun.rows(request.rows());
        Map<String, SalesPrice> stored = prices.findAllByProjectId(project).stream()
            .collect(Collectors.toMap(SalesPrice::getPriceId, Function.identity()));
        Map<String, List<SalesPriceTier>> periods = tiers.findAllByProjectId(project).stream()
            .collect(Collectors.groupingBy(one -> one.getPartnerId() + "|" + one.getItemId()));
        Map<String, PartnerView> names = partners.list(project).stream().collect(Collectors.toMap(PartnerView::partnerId, Function.identity()));
        Map<String, CatalogItemView> items = catalog.findItems(stored.values().stream().map(SalesPrice::getItemId).distinct().toList());
        int[] line = {0};
        return SheetRun.run(request.dryRun(), rows, row -> ++line[0], PriceChangeRequest.Row::version, row -> {
            SalesPrice price = row.priceId() == null ? null : stored.get(row.priceId());
            if (price == null) {
                throw new BusinessException(ErrorCode.NOT_FOUND, "This price is not there any more.");
            }
            List<SalesPriceTier> live = periods.getOrDefault(price.getPartnerId() + "|" + price.getItemId(), List.of()).stream()
                .filter(one -> one.getValidTo() == null || !one.getValidTo().isBefore(today)).toList();
            BigDecimal wanted = request.dryRun() ? null : SalesPriceService.unitPrice(SheetRun.price(row.unitPrice()));
            PartnerView partner = names.get(price.getPartnerId());
            CatalogItemView item = items.get(price.getItemId());
            String partnerName = partner == null ? null : partner.partnerName();
            String itemCode = item == null ? null : item.itemCode();
            String itemName = item == null ? null : item.itemName();
            // Sent again after a lost answer, a change from a later day finds its own period price.
            if (!request.dryRun() && from.isAfter(today) && live.stream().anyMatch(one -> isPlain(one) && from.equals(one.getValidFrom())
                && one.getUnitPrice().compareTo(wanted) == 0)) {
                return new SheetRun.Plan(price.getPriceId(), partnerName, itemCode, itemName, null, List.of(), null);
            }
            InForce now = inForce(price, live, today);
            BigDecimal next = request.dryRun() ? SalesPriceService.unitPrice(rule.apply(now.unitPrice())) : wanted;
            List<SheetResponse.Change> changes = new ArrayList<>();
            SheetRun.differ(changes, "unitPrice", SheetRun.plain(now.unitPrice()), SheetRun.plain(next));
            // The version alone could be another row's, when a period price took over in between.
            if (!request.dryRun() && !changes.isEmpty() && !SheetRun.plain(now.unitPrice()).equals(row.now())) {
                throw SheetRun.changedSince();
            }
            return new SheetRun.Plan(price.getPriceId(), partnerName, itemCode, itemName, now.version(), changes,
                () -> save(price, now, from, today, next));
        });
    }

    private void save(SalesPrice price, InForce now, LocalDate from, LocalDate today, BigDecimal next) {
        SalesPriceTier tier = now.tier();
        if (from.isAfter(today)) {
            service.changeFrom(price.getPriceId(), tier == null ? null : tier.getTierId(), now.version(), from, next);
        } else if (tier == null) {
            service.update(price.getPriceId(), new SalesPriceRequest(null, null, null, next, price.getNote(), now.version()));
        } else {
            service.updateTier(tier.getTierId(), new SalesPriceTierRequest(null, null, null, tier.getMinQuantity(), tier.getValidFrom(),
                tier.getValidTo(), next, tier.getNote(), now.version()));
        }
    }

    /** For any quantity and with no end: what a change from a later day leaves. */
    private static boolean isPlain(SalesPriceTier tier) {
        return tier.getMinQuantity().signum() == 0 && tier.getValidTo() == null;
    }

    private static InForce inForce(SalesPrice price, List<SalesPriceTier> live, LocalDate today) {
        if (live.isEmpty()) {
            return new InForce(price.getUnitPrice(), price.getVersion(), null);
        }
        SalesPriceTier only = live.get(0);
        if (live.size() == 1 && isPlain(only) && !only.getValidFrom().isAfter(today)) {
            return new InForce(only.getUnitPrice(), only.getVersion(), only);
        }
        throw new BusinessException(ErrorCode.CONFLICT, live.size() == 1 && isPlain(only)
            ? "A price from " + only.getValidFrom() + " is there already; change or remove that one first."
            : "It has prices by quantity or period; change those one by one.");
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
