package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.ItemCodes;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerKey;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerNames;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceSheetRequest;
import org.myweb.flowmat.domain.sales.domain.entity.SalesPrice;
import org.myweb.flowmat.domain.sales.repository.SalesPriceRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.sheet.SheetResponse;
import org.myweb.flowmat.global.sheet.SheetRun;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Customer prices from a sheet (docs/architecture/adr/ADR-127-price-sheets.md), saved by {@link SalesPriceService} one by one. */
@Service
public class SalesPriceSheetService {
    private final SalesPriceService service;
    private final SalesPriceRepository prices;
    private final PartnerQuery partners;
    private final CatalogQuery catalog;
    private final ProjectAccess access;
    private final TransactionTemplate transaction;

    SalesPriceSheetService(SalesPriceService service, SalesPriceRepository prices, PartnerQuery partners, CatalogQuery catalog, ProjectAccess access, PlatformTransactionManager transactions) {
        this.service = service;
        this.prices = prices;
        this.partners = partners;
        this.catalog = catalog;
        this.access = access;
        this.transaction = new TransactionTemplate(transactions);
    }

    /** What each row does to the customer's price of the item; saved too when it is no dry run. */
    public SheetResponse apply(SalesPriceSheetRequest request) {
        if (request == null || request.projectId() == null || request.projectId().isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = request.projectId().trim();
        // In a transaction that may write, so that a project whose ERP has moved is refused as a whole (ADR-124).
        transaction.executeWithoutResult(status -> access.requireProjectWriteAccess(project));
        List<SalesPriceSheetRequest.Row> rows = SheetRun.rows(request.rows());
        PartnerNames names = new PartnerNames(partners.keys(project));
        ItemCodes codes = new ItemCodes(catalog.findProjectItems(project));
        Map<String, SalesPrice> stored = prices.findAllByProjectId(project).stream()
            .collect(Collectors.toMap(one -> one.getPartnerId() + "|" + one.getItemId(), Function.identity()));
        return SheetRun.run(request.dryRun(), rows, SalesPriceSheetRequest.Row::line, SalesPriceSheetRequest.Row::version, row -> {
            PartnerKey customer = names.find(row.partnerCode(), null, row.partnerName());
            CatalogItemView item = codes.find(row.itemCode(), row.itemName());
            String key = customer.partnerId() + "|" + item.itemId();
            SalesPrice now = stored.get(key);
            BigDecimal typed = SheetRun.price(row.unitPrice());
            BigDecimal price = typed == null && now != null ? now.getUnitPrice() : SalesPriceService.unitPrice(typed);
            String noted = SalesPriceService.text(row.note(), "note", SalesPriceService.MAX_NOTE);
            String note = noted == null && now != null ? now.getNote() : noted;
            List<SheetResponse.Change> changes = new ArrayList<>();
            SheetRun.differ(changes, "unitPrice", now == null ? null : SheetRun.plain(now.getUnitPrice()), SheetRun.plain(price));
            SheetRun.differ(changes, "note", now == null ? null : now.getNote(), note);
            if (now == null) {
                service.checkNew(project, customer.partnerId(), item.itemId());
            }
            return new SheetRun.Plan(key, customer.partnerName(), item.itemCode(), item.itemName(), now == null ? null : now.getVersion(), changes, () -> {
                if (now == null) {
                    service.create(new SalesPriceRequest(project, customer.partnerId(), item.itemId(), price, note, null));
                } else {
                    service.update(now.getPriceId(), new SalesPriceRequest(null, null, null, price, note, now.getVersion()));
                }
            });
        });
    }
}
