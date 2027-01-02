package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.purchasing.api.dto.request.PurchaseCostRequest;
import org.myweb.flowmat.domain.purchasing.api.dto.request.PurchaseOrderEndRequest;
import org.myweb.flowmat.domain.purchasing.api.dto.response.PurchaseCostResponse;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseCost;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseCostShare;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReceipt;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCostRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCostShareRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReceiptRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Freight, duty and other costs of bought goods, split over the receipts that bear them
 * (docs/architecture/adr/ADR-117-purchase-extra-costs.md). Only the profit of sales orders reads them: stock value, the ledger and
 * what is owed stay as they are.
 */
@Service
@RequiredArgsConstructor
public class PurchaseCostService {
    private static final Set<String> KINDS = Set.of("freight", "duty", "customs", "insurance", "other");
    private static final String VALUE = "value";
    private static final String QUANTITY = "quantity";
    private static final BigDecimal MAX_AMOUNT = new BigDecimal("999999999999");
    private static final int MAX_RECEIPTS = 200;
    private static final int MAX_NAME = 100;
    private static final int MAX_NOTE = 500;

    private final PurchaseCostRepository costs;
    private final PurchaseCostShareRepository shares;
    private final PurchaseReceiptRepository receipts;
    private final PurchaseOrderRepository orders;
    private final PurchaseOrderLineRepository lines;
    private final CatalogQuery catalog;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** The costs that any receipt of the purchase order bears, the newest first. */
    @Transactional(readOnly = true)
    public List<PurchaseCostResponse> list(String purchaseOrderId) {
        PurchaseOrder order = orders.findById(required(purchaseOrderId, "purchaseOrderId", MAX_NAME))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(order.getProjectId());
        return responses(costs.findOfPurchaseOrder(order.getPurchaseOrderId()));
    }

    /** The same request id with the same content answers the cost it recorded; with other content it is refused. */
    @Transactional
    public PurchaseCostResponse record(PurchaseCostRequest request) {
        if (request == null) {
            throw bad("Send the cost.");
        }
        String projectId = required(request.projectId(), "projectId", MAX_NAME);
        access.requireProjectWriteAccess(projectId);
        PurchaseCost cost = new PurchaseCost();
        cost.setProjectId(projectId);
        cost.setRequestId(required(request.requestId(), "requestId", MAX_NAME));
        cost.setKind(oneOf(request.kind(), "kind", KINDS));
        cost.setVendorName(required(request.vendorName(), "vendorName", MAX_NAME));
        cost.setIncurredOn(date(request.incurredOn()));
        cost.setAmount(won(request.amount()));
        cost.setBasis(oneOf(request.basis(), "basis", Set.of(VALUE, QUANTITY)));
        cost.setNote(text(request.note(), "note", MAX_NOTE));
        List<String> wanted = receiptIds(request.receiptIds());

        costs.lockKey("purchase-cost|" + projectId);
        PurchaseCost earlier = costs.findByProjectIdAndRequestId(projectId, cost.getRequestId()).orElse(null);
        if (earlier != null) {
            if (same(earlier, cost, wanted)) {
                return responses(List.of(earlier)).get(0);
            }
            throw new BusinessException(ErrorCode.CONFLICT, "requestId already belongs to a different cost.");
        }
        List<BigDecimal> parts = CostSplit.split(cost.getAmount(), weights(projectId, cost.getBasis(), wanted));
        cost.setCostId(ids.generate());
        cost.setCostNumber(String.format(Locale.ROOT, "PC-%04d", costs.countByProjectId(projectId) + 1));
        cost.setStatus(PurchaseCost.RECORDED);
        cost.setCreatedBy(access.requireCurrentUserId());
        cost.setCreatedAt(OffsetDateTime.now());
        costs.saveAndFlush(cost);
        List<PurchaseCostShare> made = new ArrayList<>();
        for (int i = 0; i < wanted.size(); i++) {
            PurchaseCostShare share = new PurchaseCostShare();
            share.setShareId(ids.generate());
            share.setCostId(cost.getCostId());
            share.setReceiptId(wanted.get(i));
            share.setAmount(parts.get(i));
            made.add(share);
        }
        shares.saveAllAndFlush(made);
        return responses(List.of(cost)).get(0);
    }

    /** Takes a cost back, saying why; cancelling twice keeps the first. */
    @Transactional
    public PurchaseCostResponse cancel(String costId, PurchaseOrderEndRequest request) {
        PurchaseCost cost = costs.findForUpdate(costId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(cost.getProjectId());
        String reason = required(request == null ? null : request.reason(), "reason", MAX_NOTE);
        if (PurchaseCost.RECORDED.equals(cost.getStatus())) {
            cost.setStatus(PurchaseCost.CANCELLED);
            cost.setCancelledBy(access.requireCurrentUserId());
            cost.setCancelledAt(OffsetDateTime.now());
            cost.setCancelReason(reason);
            costs.saveAndFlush(cost);
        }
        return responses(List.of(cost)).get(0);
    }

    /** What each receipt weighs in the split, in the order asked. */
    private List<BigDecimal> weights(String projectId, String basis, List<String> wanted) {
        Map<String, PurchaseReceipt> found = receipts.findAllById(wanted).stream()
            .collect(Collectors.toMap(PurchaseReceipt::getReceiptId, Function.identity()));
        Map<String, PurchaseOrder> orderOf = byId(orders.findAllById(found.values().stream().map(PurchaseReceipt::getPurchaseOrderId)
            .distinct().toList()), PurchaseOrder::getPurchaseOrderId);
        if (found.size() != wanted.size() || orderOf.values().stream().anyMatch(order -> !order.getProjectId().equals(projectId))) {
            throw bad("Choose receipts of this project.");
        }
        Map<String, PurchaseOrderLine> lineOf = byId(lines.findAllById(found.values().stream().map(PurchaseReceipt::getLineId)
            .distinct().toList()), PurchaseOrderLine::getLineId);
        if (QUANTITY.equals(basis)) {
            Map<String, CatalogItemView> items = catalog.findItems(lineOf.values().stream().map(PurchaseOrderLine::getItemId).distinct().toList());
            if (items.values().stream().map(item -> Objects.toString(item.unitCode(), "")).distinct().count() > 1) {
                throw bad("The receipts are in different units; split the cost by value instead.");
            }
            return wanted.stream().map(id -> found.get(id).getQuantity()).toList();
        }
        List<BigDecimal> values = wanted.stream().map(id -> {
            PurchaseOrderLine line = lineOf.get(found.get(id).getLineId());
            if (line.getUnitPrice() == null) {
                throw bad("A receipt has no price on " + orderOf.get(found.get(id).getPurchaseOrderId()).getOrderNumber()
                    + "; split the cost by quantity instead.");
            }
            return found.get(id).getQuantity().multiply(line.getUnitPrice());
        }).toList();
        if (values.stream().allMatch(value -> value.signum() == 0)) {
            throw bad("The receipts are worth nothing; split the cost by quantity instead.");
        }
        return values;
    }

    private boolean same(PurchaseCost earlier, PurchaseCost asked, List<String> wanted) {
        return earlier.getKind().equals(asked.getKind()) && earlier.getVendorName().equals(asked.getVendorName())
            && earlier.getIncurredOn().equals(asked.getIncurredOn()) && earlier.getAmount().compareTo(asked.getAmount()) == 0
            && earlier.getBasis().equals(asked.getBasis()) && Objects.equals(earlier.getNote(), asked.getNote())
            && shares.findAllByCostIdIn(List.of(earlier.getCostId())).stream().map(PurchaseCostShare::getReceiptId)
                .collect(Collectors.toSet()).equals(Set.copyOf(wanted));
    }

    private List<PurchaseCostResponse> responses(List<PurchaseCost> found) {
        if (found.isEmpty()) {
            return List.of();
        }
        List<PurchaseCostShare> all = shares.findAllByCostIdIn(found.stream().map(PurchaseCost::getCostId).toList());
        Map<String, PurchaseReceipt> receiptOf = byId(receipts.findAllById(all.stream().map(PurchaseCostShare::getReceiptId).distinct().toList()),
            PurchaseReceipt::getReceiptId);
        Map<String, PurchaseOrder> orderOf = byId(orders.findAllById(receiptOf.values().stream().map(PurchaseReceipt::getPurchaseOrderId)
            .distinct().toList()), PurchaseOrder::getPurchaseOrderId);
        Map<String, PurchaseOrderLine> lineOf = byId(lines.findAllById(receiptOf.values().stream().map(PurchaseReceipt::getLineId)
            .distinct().toList()), PurchaseOrderLine::getLineId);
        Map<String, CatalogItemView> items = catalog.findItems(lineOf.values().stream().map(PurchaseOrderLine::getItemId).distinct().toList());
        Map<String, List<PurchaseCostShare>> byCost = all.stream().collect(Collectors.groupingBy(PurchaseCostShare::getCostId));
        return found.stream().map(cost -> new PurchaseCostResponse(cost.getCostId(), cost.getCostNumber(), cost.getKind(), cost.getVendorName(),
            cost.getIncurredOn(), cost.getAmount(), cost.getBasis(), cost.getNote(), cost.getStatus(), cost.getCreatedBy(), cost.getCreatedAt(),
            cost.getCancelledBy(), cost.getCancelledAt(), cost.getCancelReason(),
            byCost.getOrDefault(cost.getCostId(), List.of()).stream().map(share -> {
                PurchaseReceipt receipt = receiptOf.get(share.getReceiptId());
                String itemId = lineOf.get(receipt.getLineId()).getItemId();
                CatalogItemView item = items.get(itemId);
                return new PurchaseCostResponse.Share(receipt.getReceiptId(), orderOf.get(receipt.getPurchaseOrderId()).getOrderNumber(), itemId,
                    item == null ? null : item.itemCode(), receipt.getLotNo(), receipt.getQuantity(), share.getAmount());
            }).sorted(Comparator.comparing(PurchaseCostResponse.Share::orderNumber)
                .thenComparing(PurchaseCostResponse.Share::receiptId)).toList())).toList();
    }

    private static <T> Map<String, T> byId(List<T> rows, Function<T, String> id) {
        return rows.stream().collect(Collectors.toMap(id, Function.identity()));
    }

    private static List<String> receiptIds(List<String> typed) {
        if (typed == null || typed.isEmpty()) {
            throw bad("Choose at least one receipt.");
        }
        if (typed.size() > MAX_RECEIPTS) {
            throw bad("Split a cost over at most " + MAX_RECEIPTS + " receipts.");
        }
        Set<String> unique = new LinkedHashSet<>();
        for (String one : typed) {
            if (!unique.add(required(one, "receiptIds", MAX_NAME))) {
                throw bad("A receipt is chosen twice.");
            }
        }
        return List.copyOf(unique);
    }

    private static BigDecimal won(BigDecimal amount) {
        if (amount == null || amount.signum() <= 0 || amount.compareTo(MAX_AMOUNT) > 0 || amount.stripTrailingZeros().scale() > 0) {
            throw bad("amount is whole won, more than 0 and at most " + MAX_AMOUNT.toPlainString() + ".");
        }
        return amount.setScale(0);
    }

    private static LocalDate date(String value) {
        try {
            return LocalDate.parse(required(value, "incurredOn", MAX_NAME));
        } catch (DateTimeParseException invalid) {
            throw bad("incurredOn must be a date like 2041-09-10.");
        }
    }

    private static String oneOf(String value, String field, Set<String> allowed) {
        String typed = required(value, field, MAX_NAME);
        if (!allowed.contains(typed)) {
            throw bad(field + " is one of " + String.join(", ", allowed.stream().sorted().toList()) + ".");
        }
        return typed;
    }

    private static String required(String value, String field, int max) {
        String trimmed = text(value, field, max);
        if (trimmed == null) {
            throw bad(field + " is required.");
        }
        return trimmed;
    }

    private static String text(String value, String field, int max) {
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
