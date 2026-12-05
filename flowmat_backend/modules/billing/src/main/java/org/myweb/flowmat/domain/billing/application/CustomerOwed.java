package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedShipment;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.InvoicedShipmentRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.sales.application.publicapi.CustomerBalanceSource;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesShipmentQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.ShipmentView;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * What a customer owes, for sales's credit limit check (docs/architecture/adr/ADR-071-credit-limit.md decision 2): its issued
 * invoices less the issued credit notes on them (ADR-070), less all the money it paid, on an invoice or not yet (ADR-057), plus its
 * shipments that are on no invoice yet, valued as a taxable invoice would be (ADR-056 decision 4).
 */
@Component
@RequiredArgsConstructor
class CustomerOwed implements CustomerBalanceSource {
    private final SalesInvoiceRepository invoices;
    private final CustomerPaymentRepository payments;
    private final InvoicedShipmentRepository invoiced;
    private final InvoiceCredits credits;
    private final PaymentRefunds refunds;
    private final SalesShipmentQuery shipments;

    @Override
    @Transactional(readOnly = true)
    public BigDecimal owed(String projectId, String partnerId) {
        List<SalesInvoice> issued = invoices.findAllByProjectId(projectId).stream()
            .filter(one -> SalesInvoice.ISSUED.equals(one.getStatus()) && partnerId.equals(one.getPartnerId())).toList();
        Set<String> ids = issued.stream().map(SalesInvoice::getInvoiceId).collect(Collectors.toSet());
        BigDecimal billed = sum(issued.stream().map(SalesInvoice::getTotalAmount).toList())
            .subtract(ids.isEmpty() ? BigDecimal.ZERO : sum(List.copyOf(credits.byInvoice(ids).values())));
        // A payment is only ever put on its own customer's invoices, so all of them come off what it was billed.
        List<CustomerPayment> theirs = payments.findAllByProjectId(projectId).stream()
            .filter(one -> CustomerPayment.RECORDED.equals(one.getStatus()) && partnerId.equals(one.getPartnerId())).toList();
        // What was given back (ADR-076) is money the customer no longer paid.
        BigDecimal paid = sum(theirs.stream().map(CustomerPayment::getAmount).toList())
            .subtract(sum(List.copyOf(refunds.byPayment(theirs.stream().map(CustomerPayment::getPaymentId).toList()).values())));
        List<ShipmentView> sent = shipments.shippedTo(projectId, partnerId).stream().filter(ShipmentView::shipped).toList();
        Set<String> onInvoice = sent.isEmpty() ? Set.of()
            : invoiced.findAllByShipmentIdIn(sent.stream().map(ShipmentView::shipmentId).toList()).stream()
                .map(InvoicedShipment::getShipmentId).collect(Collectors.toSet());
        BigDecimal supply = InvoiceAmounts.supply(sent.stream().filter(one -> !onInvoice.contains(one.shipmentId()))
            .flatMap(one -> one.lines().stream())
            .map(line -> InvoiceAmounts.lineSupply(line.quantity(), line.unitPrice())).toList());
        BigDecimal unbilled = supply.add(InvoiceAmounts.tax(InvoiceAmounts.TAXABLE, supply));
        return billed.subtract(paid).add(unbilled);
    }

    private static BigDecimal sum(List<BigDecimal> amounts) {
        return amounts.stream().reduce(BigDecimal.ZERO, BigDecimal::add);
    }
}
