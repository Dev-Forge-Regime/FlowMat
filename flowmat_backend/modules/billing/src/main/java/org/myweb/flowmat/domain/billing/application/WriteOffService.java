package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.WriteOffRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.WriteOffResponse;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SalesWriteOff;
import org.myweb.flowmat.domain.billing.repository.PaymentAllocationRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesWriteOffRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 대손 처리(docs/architecture/adr/ADR-075-bad-debt.md): 받지 못할 돈을 발행한 매출 전표에서 떼어 낸다. 전표에 남은 받을 돈까지만,
 * 프로젝트의 청구 잠금 안에서. 같은 request id는 이미 한 대손으로 답하고, 취소하면 그 돈을 다시 받을 돈으로 둔다.
 */
@Service
@RequiredArgsConstructor
public class WriteOffService {
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;

    private final SalesWriteOffRepository writeOffs;
    private final SalesInvoiceRepository invoices;
    private final PaymentAllocationRepository allocations;
    private final InvoiceCredits invoiceCredits;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** 프로젝트의 대손, 최근 번호부터; 전표를 주면 그 전표의 것만. */
    @Transactional(readOnly = true)
    public List<WriteOffResponse> list(String projectId, String invoiceId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        String invoice = invoiceId == null || invoiceId.isBlank() ? null : invoiceId.trim();
        StorableText.require(invoice, "invoiceId");
        return responses((invoice == null ? writeOffs.findAllByProjectId(project) : writeOffs.findAllByProjectIdAndInvoiceId(project, invoice)).stream()
            .sorted(Comparator.comparing(SalesWriteOff::getWriteOffNumber, DocumentNumbers.ORDER).reversed()).toList());
    }

    @Transactional
    public WriteOffResponse writeOff(WriteOffRequest request) {
        if (request == null) {
            throw bad("Send the write-off.");
        }
        String invoiceId = required(request.invoiceId(), "invoiceId");
        String projectId = invoices.projectOf(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        invoices.lockKey(BillingLock.of(projectId));
        SalesWriteOff earlier = writeOffs.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            if (!earlier.getInvoiceId().equals(invoiceId)) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already wrote off another invoice.");
            }
            return responses(List.of(earlier)).get(0);
        }
        SalesInvoice invoice = invoices.findForUpdate(invoiceId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!SalesInvoice.ISSUED.equals(invoice.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, invoice.getInvoiceNumber() + " is cancelled.");
        }
        if (request.writtenOffOn() == null) {
            throw bad("writtenOffOn is required.");
        }
        closedMonths.requireOpen(projectId, request.writtenOffOn());
        if (request.writtenOffOn().isBefore(invoice.getIssueDate())) {
            throw bad("writtenOffOn cannot be before " + invoice.getInvoiceNumber() + " issued on " + invoice.getIssueDate() + ".");
        }
        String reason = text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the money will not be received.");
        }
        BigDecimal paid = allocations.findAllByInvoiceIdInAndReleasedAtIsNull(List.of(invoiceId)).stream()
            .map(PaymentAllocation::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal owed = invoice.getTotalAmount().subtract(paid)
            .subtract(invoiceCredits.byInvoice(List.of(invoiceId)).getOrDefault(invoiceId, BigDecimal.ZERO));
        if (owed.signum() <= 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "Nothing is owed on " + invoice.getInvoiceNumber() + ".");
        }
        BigDecimal amount = request.amount() == null ? owed : Allocations.won(request.amount());
        if (amount == null) {
            throw bad("amount is whole won, more than 0.");
        }
        if (amount.compareTo(owed) > 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "Only " + owed.toPlainString() + " is owed on " + invoice.getInvoiceNumber()
                + "; write off at most that.");
        }
        SalesWriteOff writeOff = new SalesWriteOff();
        writeOff.setWriteOffId(ids.generate());
        writeOff.setProjectId(projectId);
        writeOff.setInvoiceId(invoiceId);
        writeOff.setWriteOffNumber(String.format(Locale.ROOT, "WO-%04d", writeOffs.countByProjectId(projectId) + 1));
        writeOff.setStatus(SalesWriteOff.ISSUED);
        writeOff.setWrittenOffOn(request.writtenOffOn());
        writeOff.setPartnerId(invoice.getPartnerId());
        writeOff.setPartnerName(invoice.getPartnerName());
        writeOff.setAmount(amount);
        writeOff.setReason(reason);
        writeOff.setRequestId(requestId);
        writeOff.setCreatedBy(access.requireCurrentUserId());
        writeOff.setCreatedAt(now());
        writeOffs.saveAndFlush(writeOff);
        return responses(List.of(writeOff)).get(0);
    }

    /** 대손을 취소한다; 그 돈은 다시 받을 돈이다. 다시 보내면 그대로 답한다. */
    @Transactional
    public WriteOffResponse cancel(String writeOffId, InvoiceCancelRequest request) {
        String projectId = writeOffs.projectOf(writeOffId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(projectId);
        invoices.lockKey(BillingLock.of(projectId));
        SalesWriteOff writeOff = writeOffs.findById(writeOffId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!writeOff.issued()) {
            return responses(List.of(writeOff)).get(0);
        }
        closedMonths.requireOpen(projectId, writeOff.getWrittenOffOn());
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the write-off is cancelled.");
        }
        writeOff.setStatus(SalesWriteOff.CANCELLED);
        writeOff.setCancelledBy(access.requireCurrentUserId());
        writeOff.setCancelledAt(now());
        writeOff.setCancelReason(reason);
        writeOffs.saveAndFlush(writeOff);
        return responses(List.of(writeOff)).get(0);
    }

    private List<WriteOffResponse> responses(List<SalesWriteOff> found) {
        Map<String, SalesInvoice> invoiceOf = found.isEmpty() ? Map.of() : invoices.findAllById(
            found.stream().map(SalesWriteOff::getInvoiceId).distinct().toList()).stream()
            .collect(Collectors.toMap(SalesInvoice::getInvoiceId, Function.identity()));
        return found.stream().map(one -> {
            SalesInvoice invoice = invoiceOf.get(one.getInvoiceId());
            return new WriteOffResponse(one.getWriteOffId(), one.getProjectId(), one.getWriteOffNumber(), one.getStatus(),
                one.getInvoiceId(), invoice == null ? null : invoice.getInvoiceNumber(), one.getWrittenOffOn(), one.getPartnerId(),
                one.getPartnerName(), one.getAmount(), one.getReason(), one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(),
                one.getCancelledAt(), one.getCancelReason());
        }).toList();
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
