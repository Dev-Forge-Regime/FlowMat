package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.SalesInvoiceRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.InvoiceCandidateResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SalesInvoiceResponse;
import org.myweb.flowmat.domain.billing.domain.entity.BillingProfile;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedShipment;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoiceLine;
import org.myweb.flowmat.domain.billing.repository.BillingProfileRepository;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.InvoicedShipmentRepository;
import org.myweb.flowmat.domain.billing.repository.PaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceLineRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.BusinessNumber;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerBilling;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesShipmentQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.ShipmentView;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.InBatches;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteLineRepository;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNote;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNoteAllowance;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNoteLine;

/**
 * Sales invoices for one customer's shipments (docs/architecture/adr/ADR-056-sales-invoices.md). Amounts are whole won; both sides'
 * registered details and the lines are kept as they were when issued. An invoice is cancelled, never changed, and a shipment is on
 * at most one issued invoice.
 */
@Service
@RequiredArgsConstructor
public class SalesInvoiceService {
    static final int MAX_SHIPMENTS = 100;
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;

    private final SalesInvoiceRepository invoices;
    private final SalesInvoiceLineRepository invoiceLines;
    private final InvoicedShipmentRepository invoiced;
    private final BillingProfileRepository profiles;
    private final PaymentAllocationRepository allocations;
    private final CustomerPaymentRepository payments;
    private final InvoiceCredits credits;
    private final org.myweb.flowmat.domain.billing.repository.SalesWriteOffRepository writeOffs;
    private final SalesCreditNoteLineRepository creditLines;
    private final org.myweb.flowmat.domain.billing.repository.SalesCreditNoteAllowanceRepository allowanceLines;
    private final SalesCreditNoteRepository creditNotes;
    private final SalesShipmentQuery shipments;
    private final PartnerQuery partners;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** Newest number first; a customer or a status keeps only theirs. */
    @Transactional(readOnly = true)
    public List<SalesInvoiceResponse> list(String projectId, String partnerId, String status) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<SalesInvoice> found = invoices.findAllByProjectId(project).stream()
            .filter(one -> partnerId == null || partnerId.isBlank() || partnerId.trim().equals(one.getPartnerId()))
            .filter(one -> status == null || status.isBlank() || status.trim().equals(one.getStatus()))
            .sorted(Comparator.comparing(SalesInvoice::getInvoiceNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        return responses(found);
    }

    /** The invoices given, in their order, with their lines and what is left to pay. */
    List<SalesInvoiceResponse> responses(List<SalesInvoice> found) {
        List<String> foundIds = found.stream().map(SalesInvoice::getInvoiceId).toList();
        Map<String, List<SalesInvoiceLine>> linesOf = InBatches.of(foundIds, invoiceLines::findAllByInvoiceIdIn).stream().collect(Collectors.groupingBy(SalesInvoiceLine::getInvoiceId));
        Map<String, BigDecimal> paidOf = paid(foundIds);
        Map<String, BigDecimal> creditedOf = credits.byInvoice(foundIds);
        return found.stream().map(one -> response(one, linesOf.getOrDefault(one.getInvoiceId(), List.of()).stream()
            .sorted(Comparator.comparingInt(SalesInvoiceLine::getLineNo)).toList(), paidOf.getOrDefault(one.getInvoiceId(), BigDecimal.ZERO),
            creditedOf.getOrDefault(one.getInvoiceId(), BigDecimal.ZERO)))
            .toList();
    }

    @Transactional(readOnly = true)
    public SalesInvoiceResponse get(String invoiceId) {
        SalesInvoice invoice = invoices.findById(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(invoice.getProjectId());
        return response(invoice, invoiceLines.findAllByInvoiceIdOrderByLineNo(invoiceId),
            paid(List.of(invoiceId)).getOrDefault(invoiceId, BigDecimal.ZERO),
            credits.byInvoice(List.of(invoiceId)).getOrDefault(invoiceId, BigDecimal.ZERO));
    }

    /** The customer's shipments that are on no issued invoice, newest first, with their supply amounts. */
    @Transactional(readOnly = true)
    public List<InvoiceCandidateResponse> candidates(String projectId, String partnerId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<ShipmentView> shipped = shipments.shippedTo(project, required(partnerId, "partnerId"));
        Set<String> taken = invoiced.findAllByShipmentIdIn(shipped.stream().map(ShipmentView::shipmentId).toList()).stream()
            .map(InvoicedShipment::getShipmentId).collect(Collectors.toSet());
        return shipped.stream().filter(one -> !taken.contains(one.shipmentId()))
            .map(one -> new InvoiceCandidateResponse(one.shipmentId(), one.shipmentNumber(), one.orderNumber(), one.customerReference(),
                one.shippedOn(), one.lines().size(), InvoiceAmounts.supply(one.lines().stream()
                    .map(line -> InvoiceAmounts.lineSupply(line.quantity(), line.unitPrice())).toList())))
            .toList();
    }

    /**
     * Issues an invoice for shipments to one customer (ADR-056 decisions 3-6). The same request id answers the invoice it already
     * made, so a repeat after a lost answer makes no second one.
     */
    @Transactional
    public SalesInvoiceResponse issue(SalesInvoiceRequest request) {
        if (request == null) {
            throw bad("Send the invoice.");
        }
        String projectId = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        invoices.lockKey(BillingLock.of(projectId));
        SalesInvoice earlier = invoices.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            return response(earlier, invoiceLines.findAllByInvoiceIdOrderByLineNo(earlier.getInvoiceId()),
                paid(List.of(earlier.getInvoiceId())).getOrDefault(earlier.getInvoiceId(), BigDecimal.ZERO),
                credits.byInvoice(List.of(earlier.getInvoiceId())).getOrDefault(earlier.getInvoiceId(), BigDecimal.ZERO));
        }
        BillingProfile company = profiles.findById(projectId)
            .orElseThrow(() -> new BusinessException(ErrorCode.CONFLICT, "Enter the company's business details before issuing invoices."));
        PartnerBilling customer = partners.billingDetails(projectId, required(request.partnerId(), "partnerId"))
            .filter(PartnerBilling::customer)
            .orElseThrow(() -> bad("Choose a customer of this project."));
        String taxType = InvoiceAmounts.taxType(request.taxType());
        if (taxType == null) {
            throw bad("taxType is taxable, zero_rated or exempt.");
        }
        if (request.issueDate() == null) {
            throw bad("issueDate is required.");
        }
        closedMonths.requireOpen(projectId, request.issueDate());
        List<String> wanted = new ArrayList<>(new LinkedHashSet<>(request.shipmentIds() == null ? List.of() : request.shipmentIds()));
        if (wanted.isEmpty()) {
            throw bad("Choose at least one shipment.");
        }
        if (wanted.size() > MAX_SHIPMENTS) {
            throw bad("An invoice takes at most " + MAX_SHIPMENTS + " shipments.");
        }
        Map<String, ShipmentView> found = shipments.find(projectId, wanted).stream()
            .collect(Collectors.toMap(ShipmentView::shipmentId, Function.identity()));
        Set<String> taken = invoiced.findAllByShipmentIdIn(wanted).stream().map(InvoicedShipment::getShipmentId).collect(Collectors.toSet());
        List<ShipmentView> chosen = new ArrayList<>();
        for (String shipmentId : wanted) {
            ShipmentView shipment = found.get(shipmentId);
            if (shipment == null || !customer.partnerId().equals(shipment.partnerId())) {
                throw bad("Choose shipments to " + customer.partnerName() + " in this project.");
            }
            if (!shipment.shipped()) {
                throw new BusinessException(ErrorCode.CONFLICT, shipment.shipmentNumber() + " is cancelled.");
            }
            if (taken.contains(shipmentId)) {
                throw new BusinessException(ErrorCode.CONFLICT, shipment.shipmentNumber() + " is already on an invoice.");
            }
            if (request.issueDate().isBefore(shipment.shippedOn())) {
                throw bad("issueDate cannot be before " + shipment.shipmentNumber() + " shipped on " + shipment.shippedOn() + ".");
            }
            chosen.add(shipment);
        }
        chosen.sort(Comparator.comparing(ShipmentView::shipmentNumber, DocumentNumbers.ORDER));

        SalesInvoice invoice = new SalesInvoice();
        invoice.setInvoiceId(ids.generate());
        invoice.setProjectId(projectId);
        invoice.setInvoiceNumber(String.format(Locale.ROOT, "INV-%04d", invoices.countByProjectIdAndOpening(projectId, false) + 1));
        invoice.setStatus(SalesInvoice.ISSUED);
        invoice.setTaxType(taxType);
        invoice.setIssueDate(request.issueDate());
        int terms = customer.paymentTermsDays() == null ? 0 : customer.paymentTermsDays();
        invoice.setDueDate(request.issueDate().plusDays(terms));
        invoice.setPartnerId(customer.partnerId());
        invoice.setPartnerName(customer.partnerName());
        invoice.setPartnerBusinessNumber(BusinessNumber.digits(customer.businessNumber()));
        invoice.setPartnerRepresentative(customer.representative());
        invoice.setPartnerAddress(customer.address());
        invoice.setCompanyName(company.getCompanyName());
        invoice.setCompanyBusinessNumber(company.getBusinessNumber());
        invoice.setCompanyRepresentative(company.getRepresentative());
        invoice.setCompanyAddress(company.getAddress());
        List<SalesInvoiceLine> lines = new ArrayList<>();
        for (ShipmentView shipment : chosen) {
            for (ShipmentView.Line shipped : shipment.lines()) {
                SalesInvoiceLine line = new SalesInvoiceLine();
                line.setLineId(ids.generate());
                line.setInvoiceId(invoice.getInvoiceId());
                line.setLineNo(lines.size() + 1);
                line.setShipmentId(shipment.shipmentId());
                line.setShipmentNumber(shipment.shipmentNumber());
                line.setShipmentLineId(shipped.lineId());
                line.setItemId(shipped.itemId());
                line.setItemCode(shipped.itemCode());
                line.setItemName(shipped.itemName());
                line.setCustomerItemCode(shipped.customerItemCode());
                line.setCustomerItemName(shipped.customerItemName());
                line.setUnitCode(shipped.unitCode());
                line.setQuantity(shipped.quantity());
                line.setUnitPrice(shipped.unitPrice());
                line.setSupplyAmount(InvoiceAmounts.lineSupply(shipped.quantity(), shipped.unitPrice()));
                lines.add(line);
            }
        }
        BigDecimal supply = InvoiceAmounts.supply(lines.stream().map(SalesInvoiceLine::getSupplyAmount).toList());
        BigDecimal tax = InvoiceAmounts.tax(taxType, supply);
        invoice.setSupplyAmount(supply);
        invoice.setTaxAmount(tax);
        invoice.setTotalAmount(supply.add(tax));
        invoice.setNote(text(request.note(), "note", MAX_NOTE));
        invoice.setRequestId(requestId);
        invoice.setCreatedBy(access.requireCurrentUserId());
        invoice.setCreatedAt(now());
        invoices.saveAndFlush(invoice);
        invoiceLines.saveAllAndFlush(lines);
        invoiced.saveAllAndFlush(chosen.stream().map(shipment -> {
            InvoicedShipment row = new InvoicedShipment();
            row.setShipmentId(shipment.shipmentId());
            row.setInvoiceId(invoice.getInvoiceId());
            row.setProjectId(projectId);
            return row;
        }).toList());
        return response(invoice, lines, BigDecimal.ZERO, BigDecimal.ZERO);
    }

    /** Cancels an invoice, saying why; its shipments can be invoiced again. A repeat answers it as it is (ADR-056 decision 7). */
    @Transactional
    public SalesInvoiceResponse cancel(String invoiceId, InvoiceCancelRequest request) {
        String projectId = invoices.projectOf(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        // The billing lock before the invoice's row: a payment being recorded holds the lock and then touches the row.
        invoices.lockKey(BillingLock.of(projectId));
        SalesInvoice invoice = invoices.findForUpdate(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (SalesInvoice.CANCELLED.equals(invoice.getStatus())) {
            return response(invoice, invoiceLines.findAllByInvoiceIdOrderByLineNo(invoiceId), BigDecimal.ZERO, BigDecimal.ZERO);
        }
        closedMonths.requireOpen(projectId, invoice.getIssueDate());
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the invoice is cancelled.");
        }
        List<PaymentAllocation> paid = allocations.findAllByInvoiceIdInAndReleasedAtIsNull(List.of(invoiceId));
        if (!paid.isEmpty()) {
            String numbers = payments.findAllById(paid.stream().map(PaymentAllocation::getPaymentId).distinct().toList()).stream()
                .map(CustomerPayment::getPaymentNumber).sorted(DocumentNumbers.ORDER).collect(Collectors.joining(", "));
            throw new BusinessException(ErrorCode.CONFLICT, "Payment " + numbers + " is on this invoice; cancel the payment first.");
        }
        String notes = creditNotes.findAllByInvoiceIdIn(List.of(invoiceId)).stream()
            .filter(SalesCreditNote::issued)
            .map(SalesCreditNote::getCreditNumber).sorted(DocumentNumbers.ORDER).collect(Collectors.joining(", "));
        if (!notes.isEmpty()) {
            throw new BusinessException(ErrorCode.CONFLICT, "Credit note " + notes + " is on this invoice; cancel it first.");
        }
        String written = writeOffs.findAllByInvoiceIdIn(List.of(invoiceId)).stream()
            .filter(org.myweb.flowmat.domain.billing.domain.entity.SalesWriteOff::issued)
            .map(org.myweb.flowmat.domain.billing.domain.entity.SalesWriteOff::getWriteOffNumber).sorted(DocumentNumbers.ORDER).collect(Collectors.joining(", "));
        if (!written.isEmpty()) {
            throw new BusinessException(ErrorCode.CONFLICT, "Write-off " + written + " is on this invoice; cancel it first.");
        }
        invoiced.deleteAllInBatch(invoiced.findAllByInvoiceId(invoiceId));
        invoice.setStatus(SalesInvoice.CANCELLED);
        invoice.setCancelledBy(access.requireCurrentUserId());
        invoice.setCancelledAt(now());
        invoice.setCancelReason(reason);
        invoices.saveAndFlush(invoice);
        return response(invoice, invoiceLines.findAllByInvoiceIdOrderByLineNo(invoiceId), BigDecimal.ZERO, BigDecimal.ZERO);
    }

    /**
     * The issued invoices of a period as CSV, one row each, in the order a tax invoice form takes them (ADR-056 decision 9): issue
     * date, supplier and buyer numbers, names and representatives, supply amount, tax, the first item and how many more, note. The
     * issued credit notes of the period follow as amended tax invoices (ADR-070 decision 5): minus amounts, the invoice they amend
     * and why in the note.
     */
    @Transactional(readOnly = true)
    public String taxExport(String projectId, LocalDate from, LocalDate to) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        if (from == null || to == null || to.isBefore(from)) {
            throw bad("Give from and to dates, to on or after from.");
        }
        List<SalesInvoice> found = invoices.findAllByProjectId(project).stream()
            // What was owed before the company moved in was sold, and taxed, elsewhere (ADR-126).
            .filter(one -> SalesInvoice.ISSUED.equals(one.getStatus()) && !one.isOpening())
            .filter(one -> !one.getIssueDate().isBefore(from) && !one.getIssueDate().isAfter(to))
            .sorted(Comparator.comparing(SalesInvoice::getIssueDate).thenComparing(SalesInvoice::getInvoiceNumber, DocumentNumbers.ORDER))
            .toList();
        Map<String, List<SalesInvoiceLine>> linesOf = found.isEmpty() ? Map.of()
            : invoiceLines.findAllByInvoiceIdIn(found.stream().map(SalesInvoice::getInvoiceId).toList()).stream()
                .collect(Collectors.groupingBy(SalesInvoiceLine::getInvoiceId));
        StringBuilder csv = new StringBuilder("invoice_number,issue_date,tax_type,supplier_business_number,supplier_name,"
            + "supplier_representative,buyer_business_number,buyer_name,buyer_representative,supply_amount,tax_amount,total_amount,item,note\n");
        for (SalesInvoice one : found) {
            List<SalesInvoiceLine> lines = linesOf.getOrDefault(one.getInvoiceId(), List.of()).stream()
                .sorted(Comparator.comparingInt(SalesInvoiceLine::getLineNo)).toList();
            String item = lines.isEmpty() ? "" : lines.get(0).getItemName() + (lines.size() > 1 ? " and " + (lines.size() - 1) + " more" : "");
            csv.append(String.join(",", List.of(cell(one.getInvoiceNumber()), cell(one.getIssueDate().toString()), cell(one.getTaxType()),
                cell(BusinessNumber.formatted(one.getCompanyBusinessNumber())), cell(one.getCompanyName()), cell(one.getCompanyRepresentative()),
                cell(BusinessNumber.formatted(one.getPartnerBusinessNumber())), cell(one.getPartnerName()), cell(one.getPartnerRepresentative()),
                one.getSupplyAmount().toPlainString(), one.getTaxAmount().toPlainString(), one.getTotalAmount().toPlainString(), cell(item),
                cell(one.getNote())))).append('\n');
        }
        List<SalesCreditNote> notes = creditNotes.findAllByProjectId(project).stream()
            .filter(SalesCreditNote::issued)
            .filter(one -> !one.getIssueDate().isBefore(from) && !one.getIssueDate().isAfter(to))
            .sorted(Comparator.comparing(SalesCreditNote::getIssueDate)
                .thenComparing(SalesCreditNote::getCreditNumber, DocumentNumbers.ORDER))
            .toList();
        Map<String, SalesInvoice> amended = notes.isEmpty() ? Map.of() : invoices.findAllById(notes.stream()
            .map(SalesCreditNote::getInvoiceId).distinct().toList()).stream()
            .collect(Collectors.toMap(SalesInvoice::getInvoiceId, Function.identity()));
        Map<String, List<SalesCreditNoteLine>> creditLinesOf = notes.isEmpty() ? Map.of()
            : creditLines.findAllByCreditNoteIdIn(notes.stream().map(SalesCreditNote::getCreditNoteId)
                .toList()).stream().collect(Collectors.groupingBy(SalesCreditNoteLine::getCreditNoteId));
        Map<String, List<SalesCreditNoteAllowance>> reducedOf = notes.isEmpty() ? Map.of()
            : allowanceLines.findAllByCreditNoteIdIn(notes.stream().map(SalesCreditNote::getCreditNoteId).toList()).stream()
                .collect(Collectors.groupingBy(SalesCreditNoteAllowance::getCreditNoteId));
        for (SalesCreditNote one : notes) {
            SalesInvoice invoice = amended.get(one.getInvoiceId());
            List<SalesCreditNoteLine> lines = creditLinesOf.getOrDefault(one.getCreditNoteId(), List.of())
                .stream().sorted(Comparator.comparingInt(SalesCreditNoteLine::getLineNo)).toList();
            List<SalesCreditNoteAllowance> reduced = reducedOf.getOrDefault(one.getCreditNoteId(), List.of())
                .stream().sorted(Comparator.comparingInt(SalesCreditNoteAllowance::getLineNo)).toList();
            List<String> names = reduced.isEmpty() ? lines.stream().map(SalesCreditNoteLine::getItemName).toList()
                : reduced.stream().map(SalesCreditNoteAllowance::getItemName).toList();
            String item = names.isEmpty() ? "" : names.get(0) + (names.size() > 1 ? " and " + (names.size() - 1) + " more" : "");
            csv.append(String.join(",", List.of(cell(one.getCreditNumber()), cell(one.getIssueDate().toString()), cell(invoice.getTaxType()),
                cell(BusinessNumber.formatted(invoice.getCompanyBusinessNumber())), cell(invoice.getCompanyName()),
                cell(invoice.getCompanyRepresentative()), cell(BusinessNumber.formatted(invoice.getPartnerBusinessNumber())),
                cell(invoice.getPartnerName()), cell(invoice.getPartnerRepresentative()), one.getSupplyAmount().negate().toPlainString(),
                one.getTaxAmount().negate().toPlainString(), one.getTotalAmount().negate().toPlainString(), cell(item),
                cell("Amends " + invoice.getInvoiceNumber() + (reduced.isEmpty() ? " (returned goods): " : " (price reduction): ")
                    + one.getReason())))).append('\n');
        }
        return csv.toString();
    }

    /** A CSV cell: quoted when it holds a comma, quote or line break; a leading = + - @ is kept as text. */
    static String cell(String value) {
        if (value == null) {
            return "";
        }
        String safe = !value.isEmpty() && "=+-@".indexOf(value.charAt(0)) >= 0 ? "'" + value : value;
        return safe.matches(".*[,\"\\r\\n].*") ? "\"" + safe.replace("\"", "\"\"") + "\"" : safe;
    }

    /** What the live allocations put on each of these invoices (ADR-057 decision 4). */
    private Map<String, BigDecimal> paid(List<String> invoiceIds) {
        return InBatches.of(invoiceIds, allocations::findAllByInvoiceIdInAndReleasedAtIsNull).stream()
            .collect(Collectors.groupingBy(PaymentAllocation::getInvoiceId,
                Collectors.reducing(BigDecimal.ZERO, PaymentAllocation::getAmount, BigDecimal::add)));
    }

    private static SalesInvoiceResponse response(SalesInvoice one, List<SalesInvoiceLine> lines, BigDecimal paid, BigDecimal credited) {
        boolean issued = SalesInvoice.ISSUED.equals(one.getStatus());
        return new SalesInvoiceResponse(one.getInvoiceId(), one.getProjectId(), one.getInvoiceNumber(), one.getStatus(), one.getTaxType(),
            one.getIssueDate(), one.getDueDate(), one.getPartnerId(), one.getPartnerName(), BusinessNumber.formatted(one.getPartnerBusinessNumber()),
            one.getPartnerRepresentative(), one.getPartnerAddress(), one.getCompanyName(), BusinessNumber.formatted(one.getCompanyBusinessNumber()),
            one.getCompanyRepresentative(), one.getCompanyAddress(), one.getSupplyAmount(), one.getTaxAmount(), one.getTotalAmount(), paid,
            issued ? one.getTotalAmount().subtract(paid).subtract(credited) : BigDecimal.ZERO, one.getNote(),
            lines.stream().map(line -> new SalesInvoiceResponse.Line(line.getLineId(), line.getLineNo(), line.getShipmentId(),
                line.getShipmentNumber(), line.getItemCode(), line.getItemName(), line.getUnitCode(), line.getQuantity(), line.getUnitPrice(),
                line.getSupplyAmount(), line.getCustomerItemCode(), line.getCustomerItemName())).toList(),
            one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason(),
            issued ? credited : BigDecimal.ZERO, one.isOpening(), one.getOpeningReference());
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
