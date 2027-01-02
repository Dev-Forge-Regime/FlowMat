package org.myweb.flowmat.domain.sales.application;

import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.catalog.application.publicapi.ItemStatusRule;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.sales.api.dto.request.CustomerItemCodeRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.CustomerItemCodeResponse;
import org.myweb.flowmat.domain.sales.domain.entity.CustomerItemCode;
import org.myweb.flowmat.domain.sales.repository.CustomerItemCodeRepository;
import org.myweb.flowmat.domain.sales.repository.CustomerItemCodeRepository.Owner;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What customers call our items (docs/architecture/adr/ADR-119-customer-item-codes.md): one code per customer and item, and a code
 * names one item within a customer. Documents keep the code they were written with, so a change here does not touch them.
 */
@Service
@RequiredArgsConstructor
public class CustomerItemCodeService {
    private static final String KEY = "customer-item-code|";
    static final int MAX_CODE = 50;
    static final int MAX_NAME = 100;

    private final CustomerItemCodeRepository codes;
    private final PartnerQuery partners;
    private final CatalogQuery catalog;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** A project's codes, or one customer's, by customer and the customer's code. */
    @Transactional(readOnly = true)
    public List<CustomerItemCodeResponse> list(String projectId, String partnerId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<CustomerItemCode> found = partnerId == null || partnerId.isBlank() ? codes.findAllByProjectId(project)
            : codes.findAllByProjectIdAndPartnerId(project, partnerId.trim());
        Map<String, CatalogItemView> items = found.isEmpty() ? Map.of()
            : catalog.findItems(found.stream().map(CustomerItemCode::getItemId).distinct().toList());
        return found.stream().map(code -> response(code, items.get(code.getItemId())))
            .sorted(Comparator.comparing(CustomerItemCodeResponse::partnerId)
                .thenComparing(CustomerItemCodeResponse::customerItemCode, String.CASE_INSENSITIVE_ORDER))
            .toList();
    }

    /** A code for an active customer and an active item; a second one for the item, or a code another item has, is refused (409). */
    @Transactional
    public CustomerItemCodeResponse create(CustomerItemCodeRequest request) {
        if (request == null) {
            throw bad("Send the customer's item code.");
        }
        String project = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(project);
        PartnerView customer = customer(project, required(request.partnerId(), "partnerId"));
        CatalogItemView item = item(project, required(request.itemId(), "itemId"));
        List<CustomerItemCode> taken = lockAll(project, customer.partnerId());
        if (taken.stream().anyMatch(one -> one.getItemId().equals(item.itemId()))) {
            throw new BusinessException(ErrorCode.CONFLICT,
                customer.partnerName() + " already has a code for " + item.itemCode() + "; change that one.");
        }
        CustomerItemCode code = new CustomerItemCode();
        code.setCodeId(ids.generate());
        code.setProjectId(project);
        code.setPartnerId(customer.partnerId());
        code.setItemId(item.itemId());
        fill(code, request, taken);
        code.setVersion(0);
        code.setCreatedBy(access.requireCurrentUserId());
        code.setCreatedAt(now());
        codes.saveAndFlush(code);
        return response(code, item);
    }

    /** Whether a first code may be given to them: the same checks {@link #create} makes. Its callers check access. */
    void checkNew(String projectId, String partnerId, String itemId) {
        customer(projectId, partnerId);
        item(projectId, itemId);
    }

    /** Another code or name, from the version the screen loaded; the customer and item stay. */
    @Transactional
    public CustomerItemCodeResponse update(String codeId, CustomerItemCodeRequest request) {
        Owner owner = writable(codeId);
        if (request == null || request.expectedVersion() == null) {
            throw bad("expectedVersion is required.");
        }
        List<CustomerItemCode> taken = lockAll(owner.getProjectId(), owner.getPartnerId());
        CustomerItemCode code = find(codeId);
        if (code.getVersion() != request.expectedVersion()) {
            throw new BusinessException(ErrorCode.CONFLICT, "The customer's item code changed since it was opened; reload it and try again.");
        }
        fill(code, request, taken);
        code.setVersion(code.getVersion() + 1);
        code.setUpdatedBy(access.requireCurrentUserId());
        code.setUpdatedAt(now());
        codes.saveAndFlush(code);
        return response(code, catalog.findItems(List.of(code.getItemId())).get(code.getItemId()));
    }

    /** Removes a code; documents written with it keep it. Removing one that is gone answers 404. */
    @Transactional
    public void delete(String codeId) {
        Owner owner = writable(codeId);
        lockAll(owner.getProjectId(), owner.getPartnerId());
        codes.delete(find(codeId));
        codes.flush();
    }

    private List<CustomerItemCode> lockAll(String projectId, String partnerId) {
        codes.lockKey(KEY + projectId + "|" + partnerId);
        return codes.findAllByProjectIdAndPartnerId(projectId, partnerId);
    }

    /** Checks the typed code against the customer's others, whatever the case of its letters. */
    private void fill(CustomerItemCode code, CustomerItemCodeRequest request, List<CustomerItemCode> taken) {
        String typed = text(request.customerItemCode(), "customerItemCode", MAX_CODE);
        if (typed == null) {
            throw bad("customerItemCode is required.");
        }
        taken.stream().filter(one -> !one.getCodeId().equals(code.getCodeId()) && one.getCustomerItemCode().equalsIgnoreCase(typed))
            .findFirst().ifPresent(other -> {
                CatalogItemView item = catalog.findItems(List.of(other.getItemId())).get(other.getItemId());
                throw new BusinessException(ErrorCode.CONFLICT, item == null
                    ? "The customer already uses " + typed + " for a deleted item; remove that one first."
                    : "The customer already uses " + typed + " for " + item.itemCode() + ".");
            });
        code.setCustomerItemCode(typed);
        code.setCustomerItemName(text(request.customerItemName(), "customerItemName", MAX_NAME));
    }

    /** Whose code it is, for one who may change it. The code itself is read after the lock, or its version would be an old one. */
    private Owner writable(String codeId) {
        Owner owner = codes.ownerOf(codeId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(owner.getProjectId());
        return owner;
    }

    private CustomerItemCode find(String codeId) {
        return codes.findById(codeId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    private PartnerView customer(String projectId, String partnerId) {
        PartnerView partner = partners.find(projectId, partnerId).filter(PartnerView::customer)
            .orElseThrow(() -> bad("Choose a customer of this project."));
        if (!partner.active()) {
            throw new BusinessException(ErrorCode.CONFLICT, partner.partnerName() + " is switched off.");
        }
        return partner;
    }

    private CatalogItemView item(String projectId, String itemId) {
        CatalogItemView item = catalog.findProjectItem(projectId, itemId).orElseThrow(() -> bad("Choose an item of this project."));
        if (!ItemStatusRule.isActive(item.itemStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, ItemStatusRule.refusal(item.itemCode(), item.itemStatus(), "sell it"));
        }
        return item;
    }

    private static CustomerItemCodeResponse response(CustomerItemCode code, CatalogItemView item) {
        return new CustomerItemCodeResponse(code.getCodeId(), code.getProjectId(), code.getPartnerId(), code.getItemId(),
            item == null ? null : item.itemCode(), item == null ? null : item.itemName(), code.getCustomerItemCode(),
            code.getCustomerItemName(), code.getVersion(), code.getCreatedBy(), code.getCreatedAt(), code.getUpdatedBy(), code.getUpdatedAt());
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw bad(field + " is required.");
        }
        return value.trim();
    }

    static String text(String value, String field, int max) {
        StorableText.require(value, field);
        String trimmed = value == null || value.isBlank() ? null : value.trim();
        if (trimmed != null && trimmed.length() > max) {
            throw bad(field + " must be at most " + max + " characters.");
        }
        return trimmed;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
