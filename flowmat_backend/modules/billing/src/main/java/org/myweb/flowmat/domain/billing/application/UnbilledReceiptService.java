package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.UnbilledSupplierResponse;
import org.myweb.flowmat.domain.billing.repository.InvoicedReceiptRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.OrderSupplier;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseReceiptQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ReceiptRef;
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
    static final int LISTED = 50;
    private final PurchaseReceiptQuery receipts;
    private final InvoicedReceiptRepository invoiced;
    private final PartnerQuery partners;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final UnbilledCloseService closing;

    /**
     * One row per supplier, the largest amount first. Every receipt on no invoice is counted and added up; only each supplier's
     * oldest {@value #LISTED} are told about one by one, so that the answer stays small when invoices are never entered.
     */
    @Transactional(readOnly = true)
    public List<UnbilledSupplierResponse> unbilled(String projectId) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        List<ReceiptRef> waiting = waiting(project);
        if (waiting.isEmpty()) {
            return List.of();
        }
        List<PartnerView> known = partners.list(project);
        Map<String, String> names = known.stream().collect(Collectors.toMap(PartnerView::partnerId, PartnerView::partnerName));
        List<PartnerView> suppliers = known.stream().filter(PartnerView::supplier).toList();

        Map<String, Row> rows = new LinkedHashMap<>();
        Map<String, Optional<String>> named = new HashMap<>();
        for (ReceiptRef one : waiting) {
            String partnerId = one.supplierId();
            if (partnerId == null && one.supplierName() != null) {
                partnerId = named.computeIfAbsent(one.supplierName(), name -> Optional.ofNullable(byName(suppliers, name))).orElse(null);
            }
            String name = partnerId == null ? trimmed(one.supplierName())
                : names.getOrDefault(partnerId, trimmed(one.supplierName()));
            String key = partnerId != null ? "id " + partnerId
                : "name " + (name == null ? "" : name.toLowerCase(Locale.ROOT));
            Row row = rows.get(key);
            if (row == null) {
                // The receipts come oldest first, so the one that opens a row is its oldest.
                row = new Row(partnerId, name, calendar.date(project, one.receivedAt().toInstant()));
                rows.put(key, row);
            }
            row.count++;
            // Rounded to the won receipt by receipt, as the invoice will be.
            if (one.unitPrice() == null) {
                row.unpriced++;
            } else {
                row.supply = row.supply.add(InvoiceAmounts.lineSupply(one.quantity(), one.unitPrice()));
            }
            if (row.listed.size() < LISTED) {
                row.listed.add(one.receiptId());
            }
        }
        Map<String, ReceiptView> told = receipts.find(project, rows.values().stream().flatMap(row -> row.listed.stream()).toList())
            .stream().collect(Collectors.toMap(ReceiptView::receiptId, Function.identity()));
        return rows.values().stream()
            .map(row -> new UnbilledSupplierResponse(row.partnerId, row.name, row.count, row.supply, row.unpriced, row.oldest,
                row.listed.stream().map(told::get)
                    .map(one -> Candidates.of(one, calendar.date(project, one.receivedAt().toInstant()), null)).toList()))
            .sorted(Comparator.comparing(UnbilledSupplierResponse::supplyAmount).reversed()
                .thenComparing(UnbilledSupplierResponse::oldestReceivedOn)
                .thenComparing(one -> one.partnerName() == null ? "" : one.partnerName()))
            .toList();
    }

    /** How many receipts up to a day are on no invoice (ADR-102 shows it before closing). */
    @Transactional(readOnly = true)
    public long countReceivedBy(String projectId, LocalDate day) {
        access.requireProjectReadAccess(projectId);
        ZoneId zone = calendar.zone(projectId);
        return waiting(projectId).stream()
            .filter(one -> !one.receivedAt().atZoneSameInstant(zone).toLocalDate().isAfter(day))
            .count();
    }

    /**
     * The receipts an invoice is still waited for: on no purchase invoice, not closed by a person, and not on a line that holds
     * nothing any more (ADR-106). A line with a receipt on an invoice keeps the others.
     */
    private List<ReceiptRef> waiting(String project) {
        Set<String> taken = new HashSet<>(invoiced.findReceiptIdsByProjectId(project));
        Set<String> closed = closing.closed(project).keySet();
        List<ReceiptRef> all = receipts.refs(project);
        Set<String> billedLines = all.stream().filter(one -> taken.contains(one.receiptId())).map(ReceiptRef::lineId)
            .collect(Collectors.toSet());
        return all.stream()
            .filter(one -> !taken.contains(one.receiptId()) && !closed.contains(one.receiptId())
                && !(one.nothingHeld() && !billedLines.contains(one.lineId())))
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
        private final LocalDate oldest;
        private final List<String> listed = new ArrayList<>();
        private BigDecimal supply = BigDecimal.ZERO;
        private int count;
        private int unpriced;

        private Row(String partnerId, String name, LocalDate oldest) {
            this.partnerId = partnerId;
            this.name = name;
            this.oldest = oldest;
        }
    }
}
