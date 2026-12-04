package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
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
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesPriceResponse;
import org.myweb.flowmat.domain.sales.domain.entity.SalesPrice;
import org.myweb.flowmat.domain.sales.repository.SalesPriceRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Customer price lists (docs/architecture/adr/ADR-072-customer-prices.md): one unit price per customer and item, which a quote
 * line starts from. Quotes keep their own prices, so changing or removing one here does not touch them.
 */
@Service
@RequiredArgsConstructor
public class SalesPriceService {
    private static final String KEY = "sales-price|";
    private static final int MAX_NOTE = 500;
    private static final int MAX_INTEGER_DIGITS = 10;
    private static final int SCALE = 4;

    private final SalesPriceRepository prices;
    private final PartnerQuery partners;
    private final CatalogQuery catalog;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** A project's prices, or one customer's, by item code. */
    @Transactional(readOnly = true)
    public List<SalesPriceResponse> list(String projectId, String partnerId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<SalesPrice> found = partnerId == null || partnerId.isBlank() ? prices.findAllByProjectId(project)
            : prices.findAllByProjectIdAndPartnerId(project, partnerId.trim());
        Map<String, CatalogItemView> items = found.isEmpty() ? Map.of()
            : catalog.findItems(found.stream().map(SalesPrice::getItemId).distinct().toList());
        return found.stream().map(price -> response(price, items.get(price.getItemId())))
            .sorted(Comparator.comparing(SalesPriceResponse::partnerId)
                .thenComparing(one -> one.itemCode() == null ? "" : one.itemCode()))
            .toList();
    }

    /** A new price for an active customer and an active item; a second one for the same pair is refused (409). */
    @Transactional
    public SalesPriceResponse create(SalesPriceRequest request) {
        if (request == null) {
            throw bad("Send the price.");
        }
        String project = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(project);
        PartnerView customer = customer(project, required(request.partnerId(), "partnerId"));
        CatalogItemView item = item(project, required(request.itemId(), "itemId"));
        prices.lockKey(KEY + project + "|" + customer.partnerId() + "|" + item.itemId());
        prices.findByProjectIdAndPartnerIdAndItemId(project, customer.partnerId(), item.itemId()).ifPresent(taken -> {
            throw new BusinessException(ErrorCode.CONFLICT,
                customer.partnerName() + " already has a price for " + item.itemCode() + "; change that one.");
        });
        SalesPrice price = new SalesPrice();
        price.setPriceId(ids.generate());
        price.setProjectId(project);
        price.setPartnerId(customer.partnerId());
        price.setItemId(item.itemId());
        price.setUnitPrice(unitPrice(request.unitPrice()));
        price.setNote(text(request.note(), "note", MAX_NOTE));
        price.setVersion(0);
        price.setCreatedBy(access.requireCurrentUserId());
        price.setCreatedAt(now());
        prices.saveAndFlush(price);
        return response(price, item);
    }

    /** A new unit price or note, from the version the screen loaded; the customer and item stay. */
    @Transactional
    public SalesPriceResponse update(String priceId, SalesPriceRequest request) {
        SalesPrice price = find(priceId);
        access.requireProjectWriteAccess(price.getProjectId());
        if (request == null || request.expectedVersion() == null) {
            throw bad("expectedVersion is required.");
        }
        if (price.getVersion() != request.expectedVersion()) {
            throw new BusinessException(ErrorCode.CONFLICT, "The price changed since it was opened; reload it and try again.");
        }
        price.setUnitPrice(unitPrice(request.unitPrice()));
        price.setNote(text(request.note(), "note", MAX_NOTE));
        price.setVersion(price.getVersion() + 1);
        price.setUpdatedBy(access.requireCurrentUserId());
        price.setUpdatedAt(now());
        prices.saveAndFlush(price);
        return response(price, catalog.findItems(List.of(price.getItemId())).get(price.getItemId()));
    }

    /** Removes a price; quotes written from it keep theirs. Removing one that is gone answers 404. */
    @Transactional
    public void delete(String priceId) {
        SalesPrice price = find(priceId);
        access.requireProjectWriteAccess(price.getProjectId());
        prices.delete(price);
        prices.flush();
    }

    private SalesPrice find(String priceId) {
        return prices.findById(priceId == null ? "" : priceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    /** An active customer of the project: 400 when it is not one, 409 when it is switched off. */
    private PartnerView customer(String projectId, String partnerId) {
        PartnerView partner = partners.find(projectId, partnerId).filter(PartnerView::customer)
            .orElseThrow(() -> bad("Choose a customer of this project."));
        if (!partner.active()) {
            throw new BusinessException(ErrorCode.CONFLICT, partner.partnerName() + " is switched off.");
        }
        return partner;
    }

    private CatalogItemView item(String projectId, String itemId) {
        CatalogItemView item = catalog.findItems(List.of(itemId)).get(itemId);
        if (item == null || !projectId.equals(item.projectId())) {
            throw bad("Choose an item of this project.");
        }
        if (!ItemStatusRule.isActive(item.itemStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, ItemStatusRule.refusal(item.itemCode(), item.itemStatus(), "sell it"));
        }
        return item;
    }

    /** 0 or more, at most four decimals and ten whole digits, as an order line's price. */
    private static BigDecimal unitPrice(BigDecimal value) {
        if (value == null) {
            throw bad("unitPrice is required.");
        }
        if (value.signum() < 0) {
            throw bad("unitPrice cannot be below 0.");
        }
        BigDecimal plain = value.stripTrailingZeros();
        if (plain.scale() > SCALE) {
            throw bad("unitPrice has more than four decimals.");
        }
        if (plain.precision() - plain.scale() > MAX_INTEGER_DIGITS) {
            throw bad("unitPrice has more than " + MAX_INTEGER_DIGITS + " digits before the decimal point.");
        }
        return value.setScale(SCALE, RoundingMode.UNNECESSARY);
    }

    private static SalesPriceResponse response(SalesPrice price, CatalogItemView item) {
        return new SalesPriceResponse(price.getPriceId(), price.getProjectId(), price.getPartnerId(), price.getItemId(),
            item == null ? null : item.itemCode(), item == null ? null : item.itemName(), item == null ? null : item.unitCode(),
            price.getUnitPrice(), price.getNote(), price.getVersion(), price.getCreatedBy(), price.getCreatedAt(),
            price.getUpdatedBy(), price.getUpdatedAt());
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw bad(field + " is required.");
        }
        return value.trim();
    }

    private static String text(String value, String field, int max) {
        StorableText.require(value, field);
        if (value == null || value.isBlank()) {
            return null;
        }
        String trimmed = value.trim();
        if (trimmed.length() > max) {
            throw bad(field + " is at most " + max + " characters.");
        }
        return trimmed;
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
