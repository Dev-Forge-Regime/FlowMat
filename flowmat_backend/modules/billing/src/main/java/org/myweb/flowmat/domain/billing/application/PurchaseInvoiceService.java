package org.myweb.flowmat.domain.billing.application;

import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNote;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository;
import static org.myweb.flowmat.domain.billing.application.Fields.bad;
import static org.myweb.flowmat.domain.billing.application.Fields.conflict;
import static org.myweb.flowmat.domain.billing.application.Fields.now;
import static org.myweb.flowmat.domain.billing.application.Fields.required;
import static org.myweb.flowmat.domain.billing.application.Fields.text;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.PurchaseInvoiceRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCandidateResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseInvoiceResponse;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedReceipt;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoiceLine;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.domain.entity.UnbilledReceiptClose;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentAllocation;
import org.myweb.flowmat.domain.billing.repository.InvoicedReceiptRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceLineRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.BusinessNumber;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerBilling;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseReceiptQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ReceiptView;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Purchase invoices recorded from a supplier's receipts (docs/architecture/adr/ADR-058-purchase-invoices.md). Amounts are whole won as
 * on the sales side; the supplier's details are kept as they were; a receipt is on at most one recorded invoice. An invoice is
 * cancelled, never changed, and not while a payment is on it.
 */
@Service
@RequiredArgsConstructor
public class PurchaseInvoiceService {
    private static final int MAX_RECEIPTS = 200;
    private static final int MAX_NOTE = 500;
    private static final int MAX_NUMBER = 50;
    private static final int MAX_REQUEST_ID = 100;

    private final PurchaseInvoiceRepository invoices;
    private final PurchaseInvoiceLineRepository invoiceLines;
    private final InvoicedReceiptRepository invoiced;
    private final SupplierPaymentAllocationRepository allocations;
    private final SupplierPaymentRepository payments;
    private final SalesInvoiceRepository locks;
    private final PurchaseReceiptQuery receipts;
    private final PartnerQuery partners;
    private final ProjectCalendarQuery calendar;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final UnbilledCloseService closing;
    private final PurchaseCredits credits;
    private final PurchaseCreditNoteRepository creditNotes;
    private final IdGenerator ids;

    /** Newest number first; a supplier or a status keeps only theirs. */
    @Transactional(readOnly = true)
    public List<PurchaseInvoiceResponse> list(String projectId, String partnerId, String status) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<PurchaseInvoice> found = invoices.findAllByProjectId(project).stream()
            .filter(one -> partnerId == null || partnerId.isBlank() || partnerId.trim().equals(one.getPartnerId()))
            .filter(one -> status == null || status.isBlank() || status.trim().equals(one.getStatus()))
            .sorted(Comparator.comparing(PurchaseInvoice::getInvoiceNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        return responses(found);
    }

    @Transactional(readOnly = true)
    public PurchaseInvoiceResponse get(String invoiceId) {
        PurchaseInvoice invoice = invoices.findById(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(invoice.getProjectId());
        return responses(List.of(invoice)).get(0);
    }

    /** The supplier's receipts that are on no recorded invoice, oldest first, with their supply amounts when the line has a price. */
    @Transactional(readOnly = true)
    public List<PurchaseCandidateResponse> candidates(String projectId, String partnerId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        PartnerView supplier = supplier(project, required(partnerId, "partnerId"));
        List<ReceiptView> received = receipts.receivedFrom(project, supplier.partnerId(), supplier.partnerName());
        // Read by project: a supplier's receipts can outnumber what one list of ids may hold.
        Set<String> taken = new HashSet<>(invoiced.findReceiptIdsByProjectId(project));
        // A closed receipt can still be billed; it is shown with why it was closed (ADR-106 decision 5).
        Map<String, UnbilledReceiptClose> closed = closing.closed(project);
        return received.stream().filter(one -> !taken.contains(one.receiptId()))
            .map(one -> Candidates.of(one, calendar.date(project, one.receivedAt().toInstant()),
                closed.containsKey(one.receiptId()) ? closed.get(one.receiptId()).getReason() : null))
            .toList();
    }

    /**
     * Records a supplier's invoice for its receipts (ADR-058 decisions 2-4). The same request id answers the invoice it already
     * recorded, so a repeat after a lost answer records nothing more.
     */
    @Transactional
    public PurchaseInvoiceResponse record(PurchaseInvoiceRequest request) {
        if (request == null) {
            throw bad("Send the purchase invoice.");
        }
        String projectId = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        locks.lockKey(BillingLock.of(projectId));
        PurchaseInvoice earlier = invoices.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            return responses(List.of(earlier)).get(0);
        }
        PartnerView supplier = supplier(projectId, required(request.partnerId(), "partnerId"));
        PartnerBilling details = partners.billingDetails(projectId, supplier.partnerId()).orElseThrow(() -> bad("Choose a supplier of this project."));
        String taxType = InvoiceAmounts.taxType(request.taxType());
        if (taxType == null) {
            throw bad("taxType is taxable, zero_rated or exempt.");
        }
        if (request.issueDate() == null) {
            throw bad("issueDate is required.");
        }
        closedMonths.requireOpen(projectId, request.issueDate());
        String number = text(request.supplierInvoiceNumber(), "supplierInvoiceNumber", MAX_NUMBER);
        // One number is one of the supplier's documents, an invoice or a credit note (ADR-107 decision 3).
        if (number != null && creditNotes.findAllByProjectId(projectId).stream().anyMatch(one -> one.recorded()
            && supplier.partnerId().equals(one.getPartnerId()) && number.equalsIgnoreCase(one.getSupplierCreditNumber()))) {
            throw conflict(supplier.partnerName() + "'s document " + number + " is recorded already as a credit note.");
        }
        if (number != null && invoices.findAllByProjectId(projectId).stream().anyMatch(one -> PurchaseInvoice.RECORDED.equals(one.getStatus())
            && supplier.partnerId().equals(one.getPartnerId()) && one.getSupplierInvoiceNumber() != null
            && one.getSupplierInvoiceNumber().toLowerCase(Locale.ROOT).equals(number.toLowerCase(Locale.ROOT)))) {
            throw conflict(supplier.partnerName() + "'s invoice " + number + " is recorded already.");
        }
        List<String> wanted = new ArrayList<>(new LinkedHashSet<>(request.receiptIds() == null ? List.of() : request.receiptIds()));
        if (wanted.isEmpty()) {
            throw bad("Choose at least one receipt.");
        }
        if (wanted.size() > MAX_RECEIPTS) {
            throw bad("A purchase invoice takes at most " + MAX_RECEIPTS + " receipts.");
        }
        Map<String, ReceiptView> found = receipts.find(projectId, wanted).stream()
            .collect(Collectors.toMap(ReceiptView::receiptId, Function.identity()));
        Set<String> taken = invoiced.findAllByReceiptIdIn(wanted).stream().map(InvoicedReceipt::getReceiptId).collect(Collectors.toSet());
        List<ReceiptView> chosen = new ArrayList<>();
        for (String receiptId : wanted) {
            ReceiptView receipt = found.get(receiptId);
            if (receipt == null || !receipt.isFrom(supplier.partnerId(), supplier.partnerName())) {
                throw bad("Choose receipts from " + supplier.partnerName() + " in this project.");
            }
            if (receipt.unitPrice() == null) {
                throw bad("Line " + receipt.lineNo() + " of " + receipt.orderNumber() + " has no price; set it on the order first.");
            }
            if (taken.contains(receiptId)) {
                throw conflict(receipt.itemCode() + " received on " + receipt.orderNumber() + " is on a purchase invoice already.");
            }
            chosen.add(receipt);
        }
        chosen.sort(Comparator.comparing(ReceiptView::receivedAt).thenComparing(ReceiptView::receiptId));

        PurchaseInvoice invoice = new PurchaseInvoice();
        invoice.setInvoiceId(ids.generate());
        invoice.setProjectId(projectId);
        invoice.setInvoiceNumber(String.format(Locale.ROOT, "PIN-%04d", invoices.countByProjectIdAndOpening(projectId, false) + 1));
        invoice.setStatus(PurchaseInvoice.RECORDED);
        invoice.setTaxType(taxType);
        invoice.setIssueDate(request.issueDate());
        invoice.setDueDate(request.issueDate().plusDays(details.paymentTermsDays() == null ? 0 : details.paymentTermsDays()));
        invoice.setPartnerId(supplier.partnerId());
        invoice.setPartnerName(supplier.partnerName());
        invoice.setPartnerBusinessNumber(BusinessNumber.digits(details.businessNumber()));
        invoice.setSupplierInvoiceNumber(number);
        List<PurchaseInvoiceLine> lines = new ArrayList<>();
        for (ReceiptView receipt : chosen) {
            PurchaseInvoiceLine line = new PurchaseInvoiceLine();
            line.setLineId(ids.generate());
            line.setInvoiceId(invoice.getInvoiceId());
            line.setLineNo(lines.size() + 1);
            line.setReceiptId(receipt.receiptId());
            line.setPurchaseOrderId(receipt.purchaseOrderId());
            line.setOrderNumber(receipt.orderNumber());
            line.setItemId(receipt.itemId());
            line.setItemCode(receipt.itemCode());
            line.setItemName(receipt.itemName());
            line.setUnitCode(receipt.unitCode());
            line.setQuantity(receipt.quantity());
            line.setUnitPrice(receipt.unitPrice());
            line.setSupplyAmount(InvoiceAmounts.lineSupply(receipt.quantity(), receipt.unitPrice()));
            lines.add(line);
        }
        BigDecimal supply = InvoiceAmounts.supply(lines.stream().map(PurchaseInvoiceLine::getSupplyAmount).toList());
        BigDecimal tax = InvoiceAmounts.tax(taxType, supply);
        BigDecimal total = supply.add(tax);
        if (request.supplierTotal() != null && request.supplierTotal().compareTo(total) != 0) {
            throw conflict("The supplier's total " + request.supplierTotal().stripTrailingZeros().toPlainString() + " is not the "
                + total.toPlainString() + " the receipts work out to (supply " + supply.toPlainString() + ", tax " + tax.toPlainString()
                + "); check the quantities and prices with the supplier.");
        }
        invoice.setSupplyAmount(supply);
        invoice.setTaxAmount(tax);
        invoice.setTotalAmount(total);
        invoice.setNote(text(request.note(), "note", MAX_NOTE));
        invoice.setRequestId(requestId);
        invoice.setCreatedBy(access.requireCurrentUserId());
        invoice.setCreatedAt(now());
        invoices.saveAndFlush(invoice);
        invoiceLines.saveAllAndFlush(lines);
        invoiced.saveAllAndFlush(chosen.stream().map(receipt -> {
            InvoicedReceipt row = new InvoicedReceipt();
            row.setReceiptId(receipt.receiptId());
            row.setInvoiceId(invoice.getInvoiceId());
            row.setProjectId(projectId);
            return row;
        }).toList());
        closing.reopenBilled(projectId, wanted, invoice.getInvoiceId(), invoice.getInvoiceNumber());
        return response(invoice, lines, BigDecimal.ZERO, BigDecimal.ZERO);
    }

    /** Cancels a purchase invoice, saying why; its receipts can be invoiced again. Refused while a payment is on it (ADR-058 decision 7). */
    @Transactional
    public PurchaseInvoiceResponse cancel(String invoiceId, String reasonGiven) {
        String projectId = invoices.projectOf(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        locks.lockKey(BillingLock.of(projectId));
        PurchaseInvoice invoice = invoices.findForUpdate(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (PurchaseInvoice.CANCELLED.equals(invoice.getStatus())) {
            return responses(List.of(invoice)).get(0);
        }
        closedMonths.requireOpen(projectId, invoice.getIssueDate());
        String reason = text(reasonGiven, "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the purchase invoice is cancelled.");
        }
        List<PurchaseCreditNote> notes = creditNotes.findAllByInvoiceIdInAndStatus(List.of(invoiceId), PurchaseCreditNote.RECORDED);
        if (!notes.isEmpty()) {
            throw conflict("Credit note " + notes.stream().map(PurchaseCreditNote::getCreditNumber).sorted(DocumentNumbers.ORDER)
                .collect(Collectors.joining(", ")) + " is on this purchase invoice; cancel the credit note first.");
        }
        List<SupplierPaymentAllocation> paid = allocations.findAllByInvoiceIdInAndReleasedAtIsNull(List.of(invoiceId));
        if (!paid.isEmpty()) {
            String numbers = payments.findAllById(paid.stream().map(SupplierPaymentAllocation::getPaymentId).distinct().toList()).stream()
                .map(SupplierPayment::getPaymentNumber).sorted(DocumentNumbers.ORDER).collect(Collectors.joining(", "));
            throw conflict("Payment " + numbers + " is on this purchase invoice; cancel the payment first.");
        }
        invoiced.deleteAllInBatch(invoiced.findAllByInvoiceId(invoiceId));
        invoice.setStatus(PurchaseInvoice.CANCELLED);
        invoice.setCancelledBy(access.requireCurrentUserId());
        invoice.setCancelledAt(now());
        invoice.setCancelReason(reason);
        invoices.saveAndFlush(invoice);
        return responses(List.of(invoice)).get(0);
    }

    /** The project's supplier with this id: a partner with the supplier role. */
    private PartnerView supplier(String projectId, String partnerId) {
        return partners.find(projectId, partnerId).filter(PartnerView::supplier)
            .orElseThrow(() -> bad("Choose a supplier of this project."));
    }

    List<PurchaseInvoiceResponse> responses(List<PurchaseInvoice> found) {
        if (found.isEmpty()) {
            return List.of();
        }
        List<String> foundIds = found.stream().map(PurchaseInvoice::getInvoiceId).toList();
        Map<String, List<PurchaseInvoiceLine>> linesOf = InBatches.of(foundIds, invoiceLines::findAllByInvoiceIdIn).stream()
            .collect(Collectors.groupingBy(PurchaseInvoiceLine::getInvoiceId));
        Map<String, BigDecimal> paidOf = InBatches.of(foundIds, allocations::findAllByInvoiceIdInAndReleasedAtIsNull).stream()
            .collect(Collectors.groupingBy(SupplierPaymentAllocation::getInvoiceId,
                Collectors.reducing(BigDecimal.ZERO, SupplierPaymentAllocation::getAmount, BigDecimal::add)));
        Map<String, BigDecimal> creditedOf = credits.byInvoice(foundIds);
        return found.stream().map(one -> response(one, linesOf.getOrDefault(one.getInvoiceId(), List.of()).stream()
            .sorted(Comparator.comparingInt(PurchaseInvoiceLine::getLineNo)).toList(), paidOf.getOrDefault(one.getInvoiceId(), BigDecimal.ZERO), creditedOf.getOrDefault(one.getInvoiceId(), BigDecimal.ZERO)))
            .toList();
    }

    private static PurchaseInvoiceResponse response(PurchaseInvoice one, List<PurchaseInvoiceLine> lines, BigDecimal paid,
                                                    BigDecimal credited) {
        boolean recorded = PurchaseInvoice.RECORDED.equals(one.getStatus());
        return new PurchaseInvoiceResponse(one.getInvoiceId(), one.getProjectId(), one.getInvoiceNumber(), one.getStatus(), one.getTaxType(),
            one.getIssueDate(), one.getDueDate(), one.getPartnerId(), one.getPartnerName(), BusinessNumber.formatted(one.getPartnerBusinessNumber()),
            one.getSupplierInvoiceNumber(), one.getSupplyAmount(), one.getTaxAmount(), one.getTotalAmount(), paid,
            recorded ? one.getTotalAmount().subtract(paid).subtract(credited) : BigDecimal.ZERO, one.getNote(),
            lines.stream().map(line -> new PurchaseInvoiceResponse.Line(line.getLineId(), line.getLineNo(), line.getReceiptId(),
                line.getPurchaseOrderId(), line.getOrderNumber(), line.getItemCode(), line.getItemName(), line.getUnitCode(),
                line.getQuantity(), line.getUnitPrice(), line.getSupplyAmount())).toList(),
            one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason(), credited, one.isOpening());
    }
}
