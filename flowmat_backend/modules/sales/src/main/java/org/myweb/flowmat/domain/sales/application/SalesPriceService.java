package org.myweb.flowmat.domain.sales.application;

import org.myweb.flowmat.domain.sales.repository.SalesPriceTierRepository;
import org.myweb.flowmat.domain.sales.domain.entity.SalesPriceTier;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesPriceTierResponse;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesPriceTierRequest;
import java.time.LocalDate;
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
 * Customer price lists (docs/architecture/adr/ADR-072-customer-prices.md): one unit price per customer and item, and beside it
 * prices from a quantity on for a period (ADR-109), which a quote line starts from. Quotes keep their own prices, so changing or removing one here does not touch them.
 */
@Service
@RequiredArgsConstructor
public class SalesPriceService {
    private static final String KEY = "sales-price|";
    static final int MAX_NOTE = 500;
    private static final int MAX_INTEGER_DIGITS = 10;
    private static final int SCALE = 4;

    private static final String TIER_KEY = "sales-price-tier|";
    private static final int MAX_YEAR = 9999;

    private final SalesPriceRepository prices;
    private final SalesPriceTierRepository tiers;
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

    /** Whether a first price may be given to them: the same checks {@link #create} makes. Its callers check access. */
    void checkNew(String projectId, String partnerId, String itemId) {
        customer(projectId, partnerId);
        item(projectId, itemId);
    }

    /** A new unit price or note, from the version the screen loaded; the customer and item stay. */
    @Transactional
    public SalesPriceResponse update(String priceId, SalesPriceRequest request) {
        SalesPrice price = prices.findForUpdate(priceId == null ? "" : priceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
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

    /** A project's quantity and period prices, or one customer's, by item code, then quantity, then first day (ADR-109). */
    @Transactional(readOnly = true)
    public List<SalesPriceTierResponse> tiers(String projectId, String partnerId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<SalesPriceTier> found = partnerId == null || partnerId.isBlank() ? tiers.findAllByProjectId(project)
            : tiers.findAllByProjectIdAndPartnerId(project, partnerId.trim());
        Map<String, CatalogItemView> items = found.isEmpty() ? Map.of()
            : catalog.findItems(found.stream().map(SalesPriceTier::getItemId).distinct().toList());
        return found.stream().map(tier -> response(tier, items.get(tier.getItemId())))
            .sorted(Comparator.comparing(SalesPriceTierResponse::partnerId)
                .thenComparing(one -> one.itemCode() == null ? "" : one.itemCode())
                .thenComparing(SalesPriceTierResponse::minQuantity)
                .thenComparing(SalesPriceTierResponse::validFrom))
            .toList();
    }

    /** A new quantity and period price; one that would hold on a day another of its quantity does is refused (409). */
    @Transactional
    public SalesPriceTierResponse createTier(SalesPriceTierRequest request) {
        if (request == null) {
            throw bad("Send the price.");
        }
        String project = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(project);
        PartnerView customer = customer(project, required(request.partnerId(), "partnerId"));
        CatalogItemView item = item(project, required(request.itemId(), "itemId"));
        prices.lockKey(TIER_KEY + project + "|" + customer.partnerId() + "|" + item.itemId());
        SalesPriceTier tier = new SalesPriceTier();
        tier.setTierId(ids.generate());
        tier.setProjectId(project);
        tier.setPartnerId(customer.partnerId());
        tier.setItemId(item.itemId());
        set(tier, request);
        tier.setVersion(0);
        tier.setCreatedBy(access.requireCurrentUserId());
        tier.setCreatedAt(now());
        tiers.saveAndFlush(tier);
        return response(tier, item);
    }

    /** A new quantity, period, price or note, from the version the screen loaded; the customer and item stay. */
    @Transactional
    public SalesPriceTierResponse updateTier(String tierId, SalesPriceTierRequest request) {
        SalesPriceTierRepository.Owner owner = tiers.ownerOf(tierId == null ? "" : tierId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(owner.getProjectId());
        if (request == null || request.expectedVersion() == null) {
            throw bad("expectedVersion is required.");
        }
        prices.lockKey(TIER_KEY + owner.getProjectId() + "|" + owner.getPartnerId() + "|" + owner.getItemId());
        // First read under the lock, so the version is the one the last change left.
        SalesPriceTier tier = findTier(tierId);
        if (tier.getVersion() != request.expectedVersion()) {
            throw new BusinessException(ErrorCode.CONFLICT, "The price changed since it was opened; reload it and try again.");
        }
        set(tier, request);
        tier.setVersion(tier.getVersion() + 1);
        tier.setUpdatedBy(access.requireCurrentUserId());
        tier.setUpdatedAt(now());
        tiers.saveAndFlush(tier);
        return response(tier, catalog.findItems(List.of(tier.getItemId())).get(tier.getItemId()));
    }

    /**
     * Another price from a later day on, for any quantity (ADR-128 decision 3): what holds until then ends the day before, when it is a
     * period price, or stays as it is, when it is the price itself. Both or neither, from the version that was looked at.
     *
     * @param tierId the period price that holds now; null when the price itself does
     */
    @Transactional
    void changeFrom(String priceId, String tierId, long version, LocalDate day, BigDecimal unitPrice) {
        SalesPrice price = prices.findForUpdate(priceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(price.getProjectId());
        String note = null;
        if (tierId == null) {
            if (price.getVersion() != version) {
                throw new BusinessException(ErrorCode.CONFLICT, "The price changed since it was opened; reload it and try again.");
            }
        } else {
            SalesPriceTier tier = findTier(tierId);
            note = tier.getNote();
            updateTier(tierId, new SalesPriceTierRequest(null, null, null, tier.getMinQuantity(), tier.getValidFrom(), day.minusDays(1),
                tier.getUnitPrice(), note, version));
        }
        createTier(new SalesPriceTierRequest(price.getProjectId(), price.getPartnerId(), price.getItemId(), BigDecimal.ZERO, day, null,
            unitPrice, note, null));
    }

    /** Removes a quantity and period price; quotes written from it keep theirs. */
    @Transactional
    public void deleteTier(String tierId) {
        SalesPriceTier tier = findTier(tierId);
        access.requireProjectWriteAccess(tier.getProjectId());
        tiers.delete(tier);
        tiers.flush();
    }

    /** Checks what was sent and that no other row of the quantity holds on any of the same days, then sets it. */
    private void set(SalesPriceTier tier, SalesPriceTierRequest request) {
        BigDecimal minimum = minimum(request.minQuantity());
        LocalDate from = day(request.validFrom(), "validFrom");
        if (from == null) {
            throw bad("validFrom is required.");
        }
        LocalDate to = day(request.validTo(), "validTo");
        if (to != null && to.isBefore(from)) {
            throw bad("validTo cannot be before validFrom.");
        }
        BigDecimal price = unitPrice(request.unitPrice());
        String note = text(request.note(), "note", MAX_NOTE);
        tiers.findAllByProjectIdAndPartnerIdAndItemId(tier.getProjectId(), tier.getPartnerId(), tier.getItemId()).stream()
            .filter(other -> !other.getTierId().equals(tier.getTierId()) && other.getMinQuantity().compareTo(minimum) == 0)
            .filter(other -> (to == null || !other.getValidFrom().isAfter(to))
                && (other.getValidTo() == null || !other.getValidTo().isBefore(from)))
            .findFirst().ifPresent(other -> {
                throw new BusinessException(ErrorCode.CONFLICT, "A price from " + minimum.stripTrailingZeros().toPlainString()
                    + " already holds from " + other.getValidFrom() + (other.getValidTo() == null ? " with no end" : " to "
                    + other.getValidTo()) + "; end or change that one.");
            });
        tier.setMinQuantity(minimum);
        tier.setValidFrom(from);
        tier.setValidTo(to);
        tier.setUnitPrice(price);
        tier.setNote(note);
    }

    private SalesPriceTier findTier(String tierId) {
        return tiers.findById(tierId == null ? "" : tierId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }

    private static LocalDate day(LocalDate value, String field) {
        if (value != null && (value.getYear() < 1 || value.getYear() > MAX_YEAR)) {
            throw bad(field + " is a date like 2026-12-01.");
        }
        return value;
    }

    /** 0 or more, as a line quantity: at most four decimals and ten whole digits. */
    private static BigDecimal minimum(BigDecimal value) {
        if (value == null) {
            throw bad("minQuantity is required.");
        }
        if (value.signum() < 0) {
            throw bad("minQuantity cannot be below 0.");
        }
        BigDecimal plain = value.stripTrailingZeros();
        if (plain.scale() > SCALE || plain.precision() - plain.scale() > MAX_INTEGER_DIGITS) {
            throw bad("minQuantity has at most ten whole digits and four decimals.");
        }
        return value.setScale(SCALE, RoundingMode.UNNECESSARY);
    }

    private static SalesPriceTierResponse response(SalesPriceTier tier, CatalogItemView item) {
        return new SalesPriceTierResponse(tier.getTierId(), tier.getProjectId(), tier.getPartnerId(), tier.getItemId(),
            item == null ? null : item.itemCode(), item == null ? null : item.itemName(), item == null ? null : item.unitCode(),
            tier.getMinQuantity(), tier.getValidFrom(), tier.getValidTo(), tier.getUnitPrice(), tier.getNote(), tier.getVersion(),
            tier.getCreatedBy(), tier.getCreatedAt(), tier.getUpdatedBy(), tier.getUpdatedAt());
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
    static BigDecimal unitPrice(BigDecimal value) {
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

    static String text(String value, String field, int max) {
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
