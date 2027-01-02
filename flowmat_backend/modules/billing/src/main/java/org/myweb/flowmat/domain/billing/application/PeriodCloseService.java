package org.myweb.flowmat.domain.billing.application;

import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNote;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Objects;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.PeriodCloseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.PeriodClosePreviewResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PeriodCloseResponse;
import org.myweb.flowmat.domain.billing.domain.entity.BillingPeriodClose;
import org.myweb.flowmat.domain.billing.domain.entity.CompanyExpense;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.repository.BillingPeriodCloseRepository;
import org.myweb.flowmat.domain.billing.repository.CompanyExpenseRepository;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Closing and reopening months of money documents (docs/architecture/adr/ADR-102-month-close.md). */
@Service
@RequiredArgsConstructor
public class PeriodCloseService {
    private static final int MAX_TEXT = 500;
    private static final int MAX_REQUEST_ID = 100;

    private final BillingPeriodCloseRepository closes;
    private final SalesInvoiceRepository salesInvoices;
    private final PurchaseInvoiceRepository purchaseInvoices;
    private final PurchaseCreditNoteRepository purchaseCreditNotes;
    private final CustomerPaymentRepository customerPayments;
    private final SupplierPaymentRepository supplierPayments;
    private final CompanyExpenseRepository expenses;
    private final UnbilledReceiptService unbilled;
    private final ClosedMonths closedMonths;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final IdGenerator ids;

    @Transactional(readOnly = true)
    public PeriodCloseResponse state(String projectId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        return response(project);
    }

    /** What closing through a month would close. */
    @Transactional(readOnly = true)
    public PeriodClosePreviewResponse preview(String projectId, String throughMonth) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        YearMonth through = month(required(throughMonth, "throughMonth"));
        YearMonth closed = closedMonths.through(project).orElse(null);
        // Only what is not closed yet is shown.
        LocalDate after = closed == null ? null : closed.atEndOfMonth();
        LocalDate until = through.atEndOfMonth();
        Function<LocalDate, Boolean> closing = date -> !date.isAfter(until) && (after == null || date.isAfter(after));
        return new PeriodClosePreviewResponse(closed == null ? null : closed.plusMonths(1).toString(), through.toString(),
            sum(salesInvoices.findAllByProjectId(project).stream()
                .filter(one -> SalesInvoice.ISSUED.equals(one.getStatus()) && !one.isOpening() && closing.apply(one.getIssueDate()))
                .map(SalesInvoice::getTotalAmount).toList()),
            sum(purchaseInvoices.findAllByProjectId(project).stream()
                .filter(one -> PurchaseInvoice.RECORDED.equals(one.getStatus()) && !one.isOpening() && closing.apply(one.getIssueDate()))
                .map(PurchaseInvoice::getTotalAmount).toList()),
            sum(customerPayments.findAllByProjectId(project).stream()
                .filter(one -> CustomerPayment.RECORDED.equals(one.getStatus()) && closing.apply(one.getReceivedOn()))
                .map(CustomerPayment::getAmount).toList()),
            sum(supplierPayments.findAllByProjectId(project).stream()
                .filter(one -> SupplierPayment.RECORDED.equals(one.getStatus()) && closing.apply(one.getPaidOn()))
                .map(SupplierPayment::getAmount).toList()),
            unbilled.countReceivedBy(project, until),
            sum(purchaseCreditNotes.findAllByProjectId(project).stream()
                .filter(one -> one.recorded() && closing.apply(one.getIssueDate()))
                .map(PurchaseCreditNote::getTotalAmount).toList()),
            "viewer".equalsIgnoreCase(access.resolveCurrentUserRole(project)) ? null
                : sum(expenses.findAllByProjectIdAndStatusAndSpentOnLessThanEqual(project, CompanyExpense.RECORDED, until).stream()
                    .filter(one -> closing.apply(one.getSpentOn())).map(CompanyExpense::getAmount).toList()));
    }

    /** Closes through a month that has ended, later than what is closed already. The owner only; a repeat changes nothing. */
    @Transactional
    public PeriodCloseResponse close(PeriodCloseRequest request) {
        String project = owner(request);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        String asked = required(request.throughMonth(), "throughMonth");
        YearMonth through = month(asked);
        closes.lockKey(BillingLock.of(project));
        if (repeated(project, requestId, BillingPeriodClose.CLOSE, through)) {
            return response(project);
        }
        if (!through.isBefore(YearMonth.from(calendar.today(project)))) {
            throw bad("Only a month that has ended can be closed.");
        }
        YearMonth closed = closedMonths.through(project).orElse(null);
        if (closed != null && !through.isAfter(closed)) {
            throw new BusinessException(ErrorCode.CONFLICT, "Already closed through " + closed + ".");
        }
        add(project, BillingPeriodClose.CLOSE, through, text(request.reason(), "reason", MAX_TEXT), requestId);
        return response(project);
    }

    /** Moves the boundary back, saying why: the month asked for stays closed with all before it, and none when none is asked. */
    @Transactional
    public PeriodCloseResponse reopen(PeriodCloseRequest request) {
        String project = owner(request);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        YearMonth through = request.throughMonth() == null || request.throughMonth().isBlank() ? null : month(request.throughMonth());
        closes.lockKey(BillingLock.of(project));
        if (repeated(project, requestId, BillingPeriodClose.REOPEN, through)) {
            return response(project);
        }
        String reason = text(request.reason(), "reason", MAX_TEXT);
        if (reason == null) {
            throw bad("Say why the month is reopened.");
        }
        YearMonth closed = closedMonths.through(project).orElse(null);
        if (closed == null || through != null && !through.isBefore(closed)) {
            throw new BusinessException(ErrorCode.CONFLICT, "Reopen to a month before the last closed one.");
        }
        add(project, BillingPeriodClose.REOPEN, through, reason, requestId);
        return response(project);
    }

    private String owner(PeriodCloseRequest request) {
        if (request == null) {
            throw bad("Send the month.");
        }
        String project = required(request.projectId(), "projectId");
        access.requireProjectOwnerAccess(project);
        return project;
    }

    private boolean repeated(String project, String requestId, String action, YearMonth through) {
        return closes.findByProjectIdAndRequestId(project, requestId).map(earlier -> {
            if (!earlier.getAction().equals(action) || !Objects.equals(earlier.getClosedThrough(), first(through))) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already did something else.");
            }
            return true;
        }).orElse(false);
    }

    private void add(String project, String action, YearMonth through, String reason, String requestId) {
        BillingPeriodClose row = new BillingPeriodClose();
        row.setCloseId(ids.generate());
        row.setProjectId(project);
        row.setSeq(closes.findFirstByProjectIdOrderBySeqDesc(project).map(BillingPeriodClose::getSeq).orElse(0) + 1);
        row.setAction(action);
        row.setClosedThrough(first(through));
        row.setReason(reason);
        row.setRequestId(requestId);
        row.setActedBy(access.requireCurrentUserId());
        row.setActedAt(OffsetDateTime.now());
        closes.saveAndFlush(row);
    }

    private PeriodCloseResponse response(String project) {
        List<BillingPeriodClose> rows = closes.findAllByProjectIdOrderBySeqDesc(project);
        return new PeriodCloseResponse(rows.isEmpty() ? null : text(rows.get(0).getClosedThrough()),
            YearMonth.from(calendar.today(project)).minusMonths(1).toString(),
            "owner".equals(access.resolveCurrentUserRole(project)),
            rows.stream().map(one -> new PeriodCloseResponse.Event(one.getAction(), text(one.getClosedThrough()), one.getReason(),
                one.getActedBy(), one.getActedAt())).toList());
    }

    private static LocalDate first(YearMonth month) {
        return month == null ? null : month.atDay(1);
    }

    private static String text(LocalDate firstDay) {
        return firstDay == null ? null : YearMonth.from(firstDay).toString();
    }

    private static PeriodClosePreviewResponse.Sum sum(List<BigDecimal> amounts) {
        return new PeriodClosePreviewResponse.Sum(amounts.size(), amounts.stream().reduce(BigDecimal.ZERO, BigDecimal::add));
    }

    private static YearMonth month(String value) {
        try {
            return YearMonth.parse(value.trim());
        } catch (DateTimeParseException exception) {
            throw bad("throughMonth is like 2041-09.");
        }
    }

    private static String required(String value, String name) {
        if (value == null || value.isBlank()) {
            throw bad(name + " is required.");
        }
        return value.trim();
    }

    private static String text(String value, String name, int max) {
        StorableText.require(value, name);
        if (value == null || value.isBlank()) {
            return null;
        }
        if (value.trim().length() > max) {
            throw bad(name + " is at most " + max + " characters.");
        }
        return value.trim();
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
