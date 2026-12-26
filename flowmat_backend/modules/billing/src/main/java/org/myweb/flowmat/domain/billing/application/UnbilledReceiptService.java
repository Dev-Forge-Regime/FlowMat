package org.myweb.flowmat.domain.billing.application;

import org.springframework.transaction.annotation.Isolation;
import java.time.OffsetDateTime;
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
    private final UnbilledAsOf asOfRecords;

    /**
     * One row per supplier, the largest amount first. Every receipt on no invoice is counted and added up; only each supplier's
     * oldest {@value #LISTED} are told about one by one, so that the answer stays small when invoices are never entered.
     * With {@code asOf} it is what it was at the end of that day (ADR-101, as of a day); without, what it is now.
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<UnbilledSupplierResponse> unbilled(String projectId, LocalDate asOf) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        OffsetDateTime end = endOf(project, asOf);
        List<Row> rows = bySupplier(project, waiting(project, asOf, end));
        List<String> listed = rows.stream().flatMap(row -> row.receipts.stream().limit(LISTED).map(ReceiptRef::receiptId)).toList();
        Map<String, ReceiptView> told = views(project, listed, end);
        return rows.stream()
            .map(row -> new UnbilledSupplierResponse(row.partnerId, row.name, row.count, row.supply, row.unpriced, row.oldest,
                row.receipts.stream().limit(LISTED).map(one -> told.get(one.receiptId()))
                    .map(one -> Candidates.of(one, calendar.date(project, one.receivedAt().toInstant()), null)).toList()))
            .toList();
    }

    /** Every receipt of the list as CSV, for the books of a month end: the screen lists only the oldest of each supplier. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public String export(String projectId, LocalDate asOf) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        OffsetDateTime end = endOf(project, asOf);
        List<Row> rows = bySupplier(project, waiting(project, asOf, end));
        Map<String, ReceiptView> told = views(project,
            rows.stream().flatMap(row -> row.receipts.stream().map(ReceiptRef::receiptId)).toList(), end);
        StringBuilder csv = new StringBuilder(
            "supplier,order_number,line_no,item_code,item_name,received_on,quantity,unit,unit_price,supply_amount\n");
        for (Row row : rows) {
            for (ReceiptRef ref : row.receipts) {
                ReceiptView one = told.get(ref.receiptId());
                csv.append(String.join(",", SalesInvoiceService.cell(row.name), SalesInvoiceService.cell(one.orderNumber()),
                    String.valueOf(one.lineNo()), SalesInvoiceService.cell(one.itemCode()), SalesInvoiceService.cell(one.itemName()),
                    calendar.date(project, one.receivedAt().toInstant()).toString(), plain(one.quantity()),
                    SalesInvoiceService.cell(one.unitCode()), plain(one.unitPrice()),
                    one.unitPrice() == null ? "" : plain(InvoiceAmounts.lineSupply(one.quantity(), one.unitPrice())))).append('\n');
            }
        }
        return csv.toString();
    }

    private static String plain(BigDecimal value) {
        return value == null ? "" : value.stripTrailingZeros().toPlainString();
    }

    /** Where the day asked for ends in the project's zone; null when no day is asked for. */
    private OffsetDateTime endOf(String project, LocalDate asOf) {
        if (asOf == null) {
            return null;
        }
        if (asOf.isAfter(calendar.today(project))) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "asOf is today or a day before it.");
        }
        return asOf.plusDays(1).atStartOfDay(calendar.zone(project)).toOffsetDateTime();
    }

    private Map<String, ReceiptView> views(String project, List<String> receiptIds, OffsetDateTime end) {
        List<ReceiptView> found = end == null ? receipts.find(project, receiptIds) : receipts.findBefore(project, receiptIds, end);
        return found.stream().collect(Collectors.toMap(ReceiptView::receiptId, Function.identity()));
    }

    /** One row per supplier, the largest amount first; each row's receipts oldest first. */
    private List<Row> bySupplier(String project, List<ReceiptRef> waiting) {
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
            row.receipts.add(one);
        }
        return rows.values().stream()
            .sorted(Comparator.<Row, BigDecimal>comparing(row -> row.supply).reversed()
                .thenComparing(row -> row.oldest)
                .thenComparing(row -> row.name == null ? "" : row.name))
            .toList();
    }

    /** How many receipts were on no invoice at the end of a day (ADR-102 shows it before closing). */
    @Transactional(readOnly = true)
    public long countReceivedBy(String projectId, LocalDate day) {
        access.requireProjectReadAccess(projectId);
        return waiting(projectId, day, day.plusDays(1).atStartOfDay(calendar.zone(projectId)).toOffsetDateTime()).size();
    }

    /**
     * The receipts an invoice is still waited for, now or on a day: on no purchase invoice, not closed by a person, and not on a
     * line that holds nothing any more (ADR-106). A line with a receipt on an invoice keeps the others.
     */
    private List<ReceiptRef> waiting(String project, LocalDate asOf, OffsetDateTime end) {
        Set<String> taken;
        Set<String> closed;
        List<ReceiptRef> all;
        if (end == null) {
            taken = new HashSet<>(invoiced.findReceiptIdsByProjectId(project));
            closed = closing.closed(project).keySet();
            all = receipts.refs(project);
        } else {
            UnbilledAsOf.Standing then = asOfRecords.on(project, asOf);
            taken = then.billed();
            closed = then.closed();
            all = receipts.refsBefore(project, end);
        }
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
        private final List<ReceiptRef> receipts = new ArrayList<>();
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
