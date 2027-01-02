package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.util.ArrayList;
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
import org.myweb.flowmat.domain.purchasing.api.dto.request.SupplierItemRequest;
import org.myweb.flowmat.domain.purchasing.api.dto.request.SupplierItemSheetRequest;
import org.myweb.flowmat.domain.purchasing.domain.entity.SupplierItem;
import org.myweb.flowmat.domain.purchasing.repository.SupplierItemRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.sheet.SheetResponse;
import org.myweb.flowmat.global.sheet.SheetRun;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Items' usual suppliers from a sheet (docs/architecture/adr/ADR-127-price-sheets.md), saved by {@link SupplierItemService} one by one. */
@Service
public class SupplierItemSheetService {
    private final SupplierItemService service;
    private final SupplierItemRepository supplierItems;
    private final SupplierDirectory directory;
    private final PartnerQuery partners;
    private final CatalogQuery catalog;
    private final ProjectAccess access;
    private final TransactionTemplate transaction;

    SupplierItemSheetService(SupplierItemService service, SupplierItemRepository supplierItems, SupplierDirectory directory, PartnerQuery partners, CatalogQuery catalog, ProjectAccess access, PlatformTransactionManager transactions) {
        this.service = service;
        this.supplierItems = supplierItems;
        this.directory = directory;
        this.partners = partners;
        this.catalog = catalog;
        this.access = access;
        this.transaction = new TransactionTemplate(transactions);
    }

    /** What each row does to the item's usual supplier, its code and its price; saved too when it is no dry run. */
    public SheetResponse apply(SupplierItemSheetRequest request) {
        if (request == null || request.projectId() == null || request.projectId().isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = request.projectId().trim();
        // In a transaction that may write, so that a project whose ERP has moved is refused as a whole (ADR-124).
        transaction.executeWithoutResult(status -> access.requireProjectWriteAccess(project));
        List<SupplierItemSheetRequest.Row> rows = SheetRun.rows(request.rows());
        PartnerNames names = new PartnerNames(partners.keys(project));
        ItemCodes codes = new ItemCodes(catalog.findProjectItems(project));
        Map<String, SupplierDirectory.Entry> suppliers = directory.all(project).stream()
            .collect(Collectors.toMap(SupplierDirectory.Entry::id, Function.identity()));
        Map<String, SupplierItem> stored = supplierItems.findAllByProjectId(project).stream()
            .collect(Collectors.toMap(SupplierItem::getItemId, Function.identity()));
        return SheetRun.run(request.dryRun(), rows, SupplierItemSheetRequest.Row::line, SupplierItemSheetRequest.Row::version, row -> {
            CatalogItemView item = codes.find(row.itemCode(), row.itemName());
            SupplierItem now = stored.get(item.itemId());
            boolean named = given(row.partnerCode()) || given(row.partnerName());
            if (!named && now == null) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "Name the supplier.");
            }
            PartnerKey found = named ? names.find(row.partnerCode(), null, row.partnerName()) : null;
            String supplierId = named ? found.partnerId() : now.getSupplierId();
            SupplierDirectory.Entry supplier = suppliers.get(supplierId);
            if (supplier == null) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, (named ? found.partnerName() : supplierId)
                    + " is not a supplier; turn that role on in Partners first.");
            }
            // The code and price of the supplier before are not the new one's: blank, they are left empty.
            SupplierItem kept = now != null && now.getSupplierId().equals(supplierId) ? now : null;
            String typedCode = SupplierItemService.text(row.supplierItemCode(), "supplierItemCode", SupplierItemService.MAX_CODE);
            String code = typedCode == null && kept != null ? kept.getSupplierItemCode() : typedCode;
            BigDecimal typed = SupplierItemService.price(SheetRun.price(row.unitPrice()));
            BigDecimal price = typed == null && kept != null ? kept.getUnitPrice() : typed;
            List<SheetResponse.Change> changes = new ArrayList<>();
            SupplierDirectory.Entry before = now == null ? null : suppliers.get(now.getSupplierId());
            if (kept == null) {
                changes.add(new SheetResponse.Change("supplier", now == null ? null : before == null ? now.getSupplierId() : before.name(),
                    supplier.name()));
            }
            SheetRun.differ(changes, "supplierItemCode", now == null ? null : now.getSupplierItemCode(), code);
            SheetRun.differ(changes, "unitPrice", now == null ? null : SheetRun.plain(now.getUnitPrice()), SheetRun.plain(price));
            if (!changes.isEmpty() && !supplier.active()) {
                throw new BusinessException(ErrorCode.CONFLICT, "Supplier " + supplier.name() + " is inactive.");
            }
            return new SheetRun.Plan(item.itemId(), supplier.name(), item.itemCode(), item.itemName(), now == null ? null : now.getVersion(), changes,
                () -> service.set(new SupplierItemRequest(project, item.itemId(), supplierId, code, now == null ? null : now.getVersion(), price)));
        });
    }

    private static boolean given(String value) {
        return value != null && !value.isBlank();
    }
}
