package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCandidateResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.UnbilledSupplierResponse;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedReceipt;
import org.myweb.flowmat.domain.billing.repository.InvoicedReceiptRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.OrderSupplier;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseReceiptQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ReceiptView;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Goods received that no supplier invoice covers yet, by supplier (docs/architecture/adr/ADR-101-unbilled-receipts.md). Reads only:
 * it records nothing and changes no balance.
 */
@Service
@RequiredArgsConstructor
public class UnbilledReceiptService {
    private final PurchaseReceiptQuery receipts;
    private final InvoicedReceiptRepository invoiced;
    private final PartnerQuery partners;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    /** One row per supplier, the largest amount first. */
    @Transactional(readOnly = true)
    public List<UnbilledSupplierResponse> unbilled(String projectId) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        Set<String> taken = invoiced.findAllByProjectId(project).stream()
            .map(InvoicedReceipt::getReceiptId).collect(Collectors.toSet());
        List<ReceiptView> waiting = receipts.all(project).stream().filter(one -> !taken.contains(one.receiptId())).toList();
        if (waiting.isEmpty()) {
            return List.of();
        }
        List<PartnerView> known = partners.list(project);
        Map<String, String> names = known.stream().collect(Collectors.toMap(PartnerView::partnerId, PartnerView::partnerName));
        List<PartnerView> suppliers = known.stream().filter(PartnerView::supplier).toList();

        Map<String, Row> rows = new LinkedHashMap<>();
        for (ReceiptView one : waiting) {
            String partnerId = one.supplierId() != null ? one.supplierId() : byName(suppliers, one.supplierName());
            String name = partnerId == null ? trimmed(one.supplierName())
                : names.getOrDefault(partnerId, trimmed(one.supplierName()));
            String key = partnerId != null ? "id " + partnerId
                : "name " + (name == null ? "" : name.toLowerCase(Locale.ROOT));
            Row row = rows.computeIfAbsent(key, unused -> new Row(partnerId, name));
            BigDecimal supply = one.unitPrice() == null ? null : InvoiceAmounts.lineSupply(one.quantity(), one.unitPrice());
            if (supply == null) {
                row.unpriced++;
            } else {
                row.supply = row.supply.add(supply);
            }
            row.receipts.add(new PurchaseCandidateResponse(one.receiptId(), one.purchaseOrderId(), one.orderNumber(), one.lineNo(),
                one.itemCode(), one.itemName(), one.unitCode(), one.quantity(), one.unitPrice(), supply, one.lotNo(),
                calendar.date(project, one.receivedAt().toInstant()), one.returnedOnLine()));
        }
        return rows.values().stream()
            // The receipts come oldest first, so each row's first one is its oldest.
            .map(row -> new UnbilledSupplierResponse(row.partnerId, row.name, row.receipts.size(), row.supply, row.unpriced,
                row.receipts.get(0).receivedOn(), row.receipts))
            .sorted(Comparator.comparing(UnbilledSupplierResponse::supplyAmount).reversed()
                .thenComparing(UnbilledSupplierResponse::oldestReceivedOn)
                .thenComparing(one -> one.partnerName() == null ? "" : one.partnerName()))
            .toList();
    }

    /** The one supplier an order that carries only a name means, or null when none or more than one goes by it. */
    private static String byName(List<PartnerView> suppliers, String name) {
        List<PartnerView> found = suppliers.stream()
            .filter(one -> OrderSupplier.isFrom(null, name, one.partnerId(), one.partnerName())).toList();
        return found.size() == 1 ? found.get(0).partnerId() : null;
    }

    private static String trimmed(String name) {
        return name == null || name.isBlank() ? null : name.trim();
    }

    private static final class Row {
        private final String partnerId;
        private final String name;
        private final List<PurchaseCandidateResponse> receipts = new ArrayList<>();
        private BigDecimal supply = BigDecimal.ZERO;
        private int unpriced;

        private Row(String partnerId, String name) {
            this.partnerId = partnerId;
            this.name = name;
        }
    }
}
