package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.extern.slf4j.Slf4j;
import org.myweb.flowmat.domain.billing.api.dto.request.MonthInvoicesRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.SalesInvoiceRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.InvoiceCandidateResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.MonthInvoiceResultResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.MonthInvoicesResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SalesInvoiceResponse;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.repository.BillingProfileRepository;
import org.myweb.flowmat.domain.billing.repository.InvoicedShipmentRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.sales.application.publicapi.SalesShipmentQuery;
import org.myweb.flowmat.domain.sales.application.publicapi.ShipmentView;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The invoices of a month in one go (docs/architecture/adr/ADR-125-month-end-batch.md). Each customer's is issued by
 * {@link SalesInvoiceService#issue} in a transaction of its own, so one that cannot be stops no other, and every rule of an
 * invoice issued alone holds here too.
 */
@Slf4j
@Service
public class MonthInvoiceService {
    private static final int MAX_CUSTOMERS = 500;
    /** The request id of a batch is followed by ":" and the customer's id, in the 100 an invoice keeps. */
    private static final int MAX_REQUEST_ID = 49;

    private final SalesInvoiceService invoicing;
    private final UninvoicedShipments uninvoiced;
    private final SalesInvoiceRepository invoices;
    private final InvoicedShipmentRepository invoiced;
    private final BillingProfileRepository profiles;
    private final SalesShipmentQuery shipments;
    private final PartnerQuery partners;
    private final ProjectAccess access;
    private final TransactionTemplate transaction;

    MonthInvoiceService(SalesInvoiceService invoicing, UninvoicedShipments uninvoiced, SalesInvoiceRepository invoices,
                        InvoicedShipmentRepository invoiced, BillingProfileRepository profiles, SalesShipmentQuery shipments,
                        PartnerQuery partners, ProjectAccess access, PlatformTransactionManager transactions) {
        this.invoicing = invoicing;
        this.uninvoiced = uninvoiced;
        this.invoices = invoices;
        this.invoiced = invoiced;
        this.profiles = profiles;
        this.shipments = shipments;
        this.partners = partners;
        this.access = access;
        this.transaction = new TransactionTemplate(transactions);
    }

    /** What shipped in the month and is on no invoice, by customer name, and why one cannot be invoiced here. Nothing is stored. */
    @Transactional(readOnly = true)
    public MonthInvoicesResponse waiting(String projectId, String month) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        YearMonth wanted = month(required(month, "month"));
        Map<String, List<UninvoicedShipments.Waiting>> byCustomer = new HashMap<>();
        int earlier = 0;
        YearMonth earliest = null;
        for (UninvoicedShipments.Waiting one : uninvoiced.find(project)) {
            YearMonth shipped = YearMonth.from(one.shipment().shippedOn());
            if (shipped.equals(wanted)) {
                byCustomer.computeIfAbsent(one.shipment().partnerId(), id -> new ArrayList<>()).add(one);
            } else if (shipped.isBefore(wanted)) {
                earlier++;
                earliest = earliest == null || shipped.isBefore(earliest) ? shipped : earliest;
            }
        }
        Map<String, PartnerView> known = partners.list(project).stream()
            .collect(Collectors.toMap(PartnerView::partnerId, Function.identity()));
        Map<String, String> taxTypes = new HashMap<>();
        invoices.findAllByProjectId(project).stream().filter(one -> SalesInvoice.ISSUED.equals(one.getStatus()) && !one.isOpening())
            .sorted(Comparator.comparing(SalesInvoice::getCreatedAt)).forEach(one -> taxTypes.put(one.getPartnerId(), one.getTaxType()));
        List<MonthInvoicesResponse.Customer> customers = byCustomer.entrySet().stream().map(entry -> {
            List<InvoiceCandidateResponse> theirs = entry.getValue().stream().map(MonthInvoiceService::candidate)
                .sorted(Comparator.comparing(InvoiceCandidateResponse::shipmentNumber, DocumentNumbers.ORDER)).toList();
            BigDecimal supply = theirs.stream().map(InvoiceCandidateResponse::supplyAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
            PartnerView partner = known.get(entry.getKey());
            return new MonthInvoicesResponse.Customer(entry.getKey(),
                partner == null ? entry.getValue().get(0).shipment().partnerName() : partner.partnerName(),
                taxTypes.getOrDefault(entry.getKey(), InvoiceAmounts.TAXABLE), supply, theirs,
                partner == null || !partner.customer() ? "not_customer"
                    : theirs.size() > SalesInvoiceService.MAX_SHIPMENTS ? "too_many_shipments"
                    : supply.signum() == 0 ? "nothing_to_charge" : null);
        }).sorted(Comparator.comparing(MonthInvoicesResponse.Customer::partnerName)
            .thenComparing(MonthInvoicesResponse.Customer::partnerId)).toList();
        return new MonthInvoicesResponse(project, wanted.toString(), wanted.atEndOfMonth(), profiles.existsById(project), customers,
            earlier, earliest == null ? null : earliest.toString());
    }

    /**
     * Issues one invoice for each customer, one after another, and tells of each. Not one transaction on purpose: what is issued
     * stays when a later customer is refused or the answer is lost, and the same request id then goes on with the rest.
     */
    public MonthInvoiceResultResponse issue(MonthInvoicesRequest request) {
        if (request == null) {
            throw bad("Send the invoices.");
        }
        String project = required(request.projectId(), "projectId");
        // In a transaction that may write, so that a project whose ERP has moved is refused as a whole (ADR-124).
        transaction.executeWithoutResult(status -> access.requireProjectWriteAccess(project));
        String requestId = required(request.requestId(), "requestId");
        StorableText.require(requestId, "requestId");
        if (requestId.length() > MAX_REQUEST_ID) {
            throw bad("requestId must be at most " + MAX_REQUEST_ID + " characters.");
        }
        LocalDate issueDate = request.issueDate();
        if (issueDate == null) {
            throw bad("issueDate is required.");
        }
        List<MonthInvoicesRequest.Customer> wanted = request.customers() == null ? List.of() : request.customers();
        if (wanted.isEmpty()) {
            throw bad("Choose at least one customer.");
        }
        if (wanted.size() > MAX_CUSTOMERS) {
            throw bad("Invoice at most " + MAX_CUSTOMERS + " customers at once.");
        }
        Set<String> seen = new HashSet<>();
        for (MonthInvoicesRequest.Customer one : wanted) {
            if (one == null || !seen.add(required(one.partnerId(), "partnerId"))) {
                throw bad("Name each customer once.");
            }
            StorableText.require(one.partnerId(), "partnerId");
            if (one.shipmentIds() != null) {
                one.shipmentIds().forEach(id -> StorableText.require(required(id, "shipmentIds"), "shipmentIds"));
            }
        }
        List<MonthInvoiceResultResponse.Row> rows = wanted.stream().map(one -> issueOne(project, issueDate, one, requestId)).toList();
        int issued = (int) rows.stream().filter(one -> "issued".equals(one.outcome())).count();
        return new MonthInvoiceResultResponse(issued, rows.size() - issued, rows);
    }

    private MonthInvoiceResultResponse.Row issueOne(String project, LocalDate issueDate, MonthInvoicesRequest.Customer one,
                                                    String requestId) {
        String partnerId = one.partnerId().trim();
        Set<String> asked = one.shipmentIds() == null ? Set.of() : new HashSet<>(one.shipmentIds());
        try {
            SalesInvoiceResponse made = invoicing.issue(new SalesInvoiceRequest(project, partnerId, one.shipmentIds(), issueDate,
                one.taxType(), null, requestId + ":" + partnerId));
            // A repeat is answered with what the first made, which need not be what is asked for now.
            if (!made.lines().stream().map(SalesInvoiceResponse.Line::shipmentId).collect(Collectors.toSet()).equals(asked)) {
                return skipped(partnerId, "refused", "This request id already did something else.");
            }
            if (SalesInvoice.CANCELLED.equals(made.status())) {
                return skipped(partnerId, "cancelled_since", made.invoiceNumber() + " was issued and has been cancelled since.");
            }
            return new MonthInvoiceResultResponse.Row(partnerId, "issued", made.invoiceId(), made.invoiceNumber(), made.totalAmount(),
                null, null);
        } catch (BusinessException refusal) {
            return skipped(partnerId, reason(project, asked), refusal.getMessage());
        } catch (DataAccessException failure) {
            // Rolled back with everything of this customer's; the others go on, and the same request can be sent again.
            log.warn("An invoice of a month-end batch could not be written, project {}", project, failure);
            return skipped(partnerId, "refused", "It could not be saved. Try again.");
        }
    }

    /** What changed since the shipments were shown, told apart so that the screen can say it. */
    private String reason(String project, Collection<String> asked) {
        // Only this project's: nothing is told of another's shipment, not even that it is there.
        if (invoiced.findAllByShipmentIdIn(asked).stream().anyMatch(one -> project.equals(one.getProjectId()))) {
            return "already_invoiced";
        }
        return shipments.find(project, asked).stream().anyMatch(one -> !one.shipped()) ? "shipment_cancelled" : "refused";
    }

    private static MonthInvoiceResultResponse.Row skipped(String partnerId, String reason, String message) {
        return new MonthInvoiceResultResponse.Row(partnerId, "skipped", null, null, null, reason, message);
    }

    private static InvoiceCandidateResponse candidate(UninvoicedShipments.Waiting one) {
        ShipmentView shipment = one.shipment();
        return new InvoiceCandidateResponse(shipment.shipmentId(), shipment.shipmentNumber(), shipment.orderNumber(),
            shipment.customerReference(), shipment.shippedOn(), shipment.lines().size(), one.supply());
    }

    private static YearMonth month(String value) {
        try {
            return YearMonth.parse(value);
        } catch (DateTimeParseException exception) {
            throw bad("month is like 2041-09.");
        }
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw bad(field + " is required.");
        }
        return value.trim();
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
