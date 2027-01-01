package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.TodayWorkResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.TodayWorkResponse.Group;
import org.myweb.flowmat.domain.billing.api.dto.response.TodayWorkResponse.Row;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedShipment;
import org.myweb.flowmat.domain.billing.repository.InvoicedShipmentRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.LatePurchaseQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.LatePurchaseQuery.LatePurchase;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesDueQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesShipmentQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The documents someone has to act on today (docs/architecture/adr/ADR-111-today-work.md). Worked out when read, never kept. */
@Service
@RequiredArgsConstructor
public class TodayWorkService {
    static final int LISTED = 20;
    static final int PAY_DAYS = 7;

    private final InvoiceSearchService invoices;
    private final InvoicedShipmentRepository invoiced;
    private final SalesDueQuery sales;
    private final SalesShipmentQuery shipments;
    private final LatePurchaseQuery purchases;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    @Transactional(readOnly = true)
    public TodayWorkResponse today(String projectId) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        LocalDate today = calendar.today(project);
        LocalDate payUntil = today.plusDays(PAY_DAYS);
        List<LatePurchase> late = purchases.late(project, today);
        return new TodayWorkResponse(today, payUntil,
            group(sales.ordersDue(project, today).stream()
                .map(one -> new Row(one.salesOrderId(), one.orderNumber(), one.partnerName(), one.dueDate(), one.value())).toList(), 0),
            group(notInvoiced(project), 0),
            group(invoices.openSales(project, null).stream().filter(one -> one.dueDate().isBefore(today))
                .map(one -> new Row(one.invoiceId(), one.invoiceNumber(), one.partnerName(), one.dueDate(), one.balance())).toList(), 0),
            group(invoices.openPurchase(project, null).stream().filter(one -> !one.dueDate().isAfter(payUntil))
                .map(one -> new Row(one.invoiceId(), one.invoiceNumber(), one.partnerName(), one.dueDate(), one.balance())).toList(), 0),
            group(late.stream()
                .map(one -> new Row(one.purchaseOrderId(), one.orderNumber(), one.supplierName(), one.expectedDate(), one.value())).toList(),
                late.stream().mapToInt(LatePurchase::unpricedLines).sum()));
    }

    /** Shipments an invoice could be issued for, at the supply amount it would have. */
    private List<Row> notInvoiced(String project) {
        Set<String> waiting = sales.shippedIds(project);
        Set<String> taken = InBatches.of(waiting, invoiced::findAllByShipmentIdIn).stream().map(InvoicedShipment::getShipmentId)
            .collect(Collectors.toSet());
        List<String> left = waiting.stream().filter(id -> !taken.contains(id)).toList();
        return InBatches.of(left, ids -> shipments.find(project, ids)).stream()
            .map(one -> new Row(one.shipmentId(), one.shipmentNumber(), one.partnerName(), one.shippedOn(), InvoiceAmounts.supply(
                one.lines().stream().map(line -> InvoiceAmounts.lineSupply(line.quantity(), line.unitPrice())).toList())))
            .toList();
    }

    /** Oldest first. Amounts are rounded to the won once they are added up. */
    private static Group group(List<Row> rows, int unpricedLines) {
        return new Group(rows.size(), won(rows.stream().map(Row::amount).reduce(BigDecimal.ZERO, BigDecimal::add)), unpricedLines,
            rows.stream().sorted(Comparator.comparing(Row::date).thenComparing(Row::number, DocumentNumbers.ORDER)).limit(LISTED)
                .map(one -> new Row(one.id(), one.number(), one.partnerName(), one.date(), won(one.amount()))).toList());
    }

    private static BigDecimal won(BigDecimal amount) {
        return amount.setScale(0, RoundingMode.HALF_UP);
    }
}
