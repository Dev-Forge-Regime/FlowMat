package org.myweb.flowmat.domain.sales.application;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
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
import org.myweb.flowmat.domain.sales.api.dto.request.CustomerItemCodeRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.CustomerItemCodeSheetRequest;
import org.myweb.flowmat.domain.sales.domain.entity.CustomerItemCode;
import org.myweb.flowmat.domain.sales.repository.CustomerItemCodeRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.sheet.SheetResponse;
import org.myweb.flowmat.global.sheet.SheetRun;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** What customers call our items, from a sheet (docs/architecture/adr/ADR-127-price-sheets.md), saved by {@link CustomerItemCodeService} one by one. */
@Service
public class CustomerItemCodeSheetService {
    private final CustomerItemCodeService service;
    private final CustomerItemCodeRepository codes;
    private final PartnerQuery partners;
    private final CatalogQuery catalog;
    private final ProjectAccess access;
    private final TransactionTemplate transaction;

    CustomerItemCodeSheetService(CustomerItemCodeService service, CustomerItemCodeRepository codes, PartnerQuery partners, CatalogQuery catalog, ProjectAccess access, PlatformTransactionManager transactions) {
        this.service = service;
        this.codes = codes;
        this.partners = partners;
        this.catalog = catalog;
        this.access = access;
        this.transaction = new TransactionTemplate(transactions);
    }

    /** What each row does to the customer's code of the item; saved too when it is no dry run. */
    public SheetResponse apply(CustomerItemCodeSheetRequest request) {
        if (request == null || request.projectId() == null || request.projectId().isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = request.projectId().trim();
        // In a transaction that may write, so that a project whose ERP has moved is refused as a whole (ADR-124).
        transaction.executeWithoutResult(status -> access.requireProjectWriteAccess(project));
        List<CustomerItemCodeSheetRequest.Row> rows = SheetRun.rows(request.rows());
        PartnerNames names = new PartnerNames(partners.keys(project));
        List<CatalogItemView> all = catalog.findProjectItems(project);
        ItemCodes items = new ItemCodes(all);
        Map<String, String> codeOf = all.stream().collect(Collectors.toMap(CatalogItemView::itemId, CatalogItemView::itemCode));
        List<CustomerItemCode> found = codes.findAllByProjectId(project);
        Map<String, CustomerItemCode> stored = found.stream()
            .collect(Collectors.toMap(one -> one.getPartnerId() + "|" + one.getItemId(), Function.identity()));
        // Which item each customer uses a code for, as the rows before leave it: a dry run then refuses what saving would.
        Map<String, String> holder = new HashMap<>();
        found.forEach(one -> holder.put(held(one.getPartnerId(), one.getCustomerItemCode()), one.getItemId()));
        return SheetRun.run(request.dryRun(), rows, CustomerItemCodeSheetRequest.Row::line, CustomerItemCodeSheetRequest.Row::version, row -> {
            PartnerKey customer = names.find(row.partnerCode(), null, row.partnerName());
            CatalogItemView item = items.find(row.itemCode(), row.itemName());
            String key = customer.partnerId() + "|" + item.itemId();
            CustomerItemCode now = stored.get(key);
            String typed = CustomerItemCodeService.text(row.customerItemCode(), "customerItemCode", CustomerItemCodeService.MAX_CODE);
            if (typed == null && now == null) {
                throw new BusinessException(ErrorCode.BAD_REQUEST, "customerItemCode is required.");
            }
            String code = typed == null ? now.getCustomerItemCode() : typed;
            String called = CustomerItemCodeService.text(row.customerItemName(), "customerItemName", CustomerItemCodeService.MAX_NAME);
            String name = called == null && now != null ? now.getCustomerItemName() : called;
            List<SheetResponse.Change> changes = new ArrayList<>();
            SheetRun.differ(changes, "customerItemCode", now == null ? null : now.getCustomerItemCode(), code);
            SheetRun.differ(changes, "customerItemName", now == null ? null : now.getCustomerItemName(), name);
            if (now == null) {
                service.checkNew(project, customer.partnerId(), item.itemId());
            }
            String other = holder.get(held(customer.partnerId(), code));
            if (other != null && !other.equals(item.itemId())) {
                throw new BusinessException(ErrorCode.CONFLICT, codeOf.get(other) == null
                    ? "The customer already uses " + code + " for a deleted item; remove that one first."
                    : "The customer already uses " + code + " for " + codeOf.get(other) + ".");
            }
            if (now != null) {
                holder.remove(held(customer.partnerId(), now.getCustomerItemCode()));
            }
            holder.put(held(customer.partnerId(), code), item.itemId());
            return new SheetRun.Plan(key, customer.partnerName(), item.itemCode(), item.itemName(), now == null ? null : now.getVersion(), changes, () -> {
                if (now == null) {
                    service.create(new CustomerItemCodeRequest(project, customer.partnerId(), item.itemId(), code, name, null));
                } else {
                    service.update(now.getCodeId(), new CustomerItemCodeRequest(null, null, null, code, name, now.getVersion()));
                }
            });
        });
    }

    private static String held(String partnerId, String code) {
        return partnerId + "|" + code.toLowerCase(Locale.ROOT);
    }
}
