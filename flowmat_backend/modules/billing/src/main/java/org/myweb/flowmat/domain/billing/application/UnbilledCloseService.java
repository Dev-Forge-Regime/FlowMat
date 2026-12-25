package org.myweb.flowmat.domain.billing.application;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.UnbilledCloseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.ClosedReceiptPageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.UnbilledStateResponse;
import org.myweb.flowmat.domain.billing.domain.entity.UnbilledReceiptClose;
import org.myweb.flowmat.domain.billing.repository.InvoicedReceiptRepository;
import org.myweb.flowmat.domain.billing.repository.UnbilledReceiptCloseRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseReceiptQuery;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ReceiptView;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.springframework.data.domain.Limit;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Receipts a person says no supplier invoice will come for, and taking that back (ADR-106). It changes no balance, ledger,
 * receipt or stock, so a closed month is no obstacle.
 */
@Service
@RequiredArgsConstructor
public class UnbilledCloseService {
    private static final int MAX_REASON = 500;
    private static final int MAX_REQUEST_ID = 100;

    private final UnbilledReceiptCloseRepository closes;
    private final InvoicedReceiptRepository invoiced;
    private final PurchaseReceiptQuery receipts;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final IdGenerator ids;

    @Transactional
    public UnbilledStateResponse close(String receiptId, UnbilledCloseRequest request) {
        return act(receiptId, request, UnbilledReceiptClose.CLOSE);
    }

    @Transactional
    public UnbilledStateResponse reopen(String receiptId, UnbilledCloseRequest request) {
        return act(receiptId, request, UnbilledReceiptClose.REOPEN);
    }

    private UnbilledStateResponse act(String receiptId, UnbilledCloseRequest request, String action) {
        if (request == null) {
            throw bad("Send the request.");
        }
        String project = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(project);
        String requestId = required(request.requestId(), "requestId");
        if (requestId.length() > MAX_REQUEST_ID) {
            throw bad("requestId is at most " + MAX_REQUEST_ID + " characters.");
        }
        closes.lockKey(BillingLock.of(project));
        UnbilledReceiptClose earlier = closes.findByProjectIdAndRequestId(project, requestId).orElse(null);
        if (earlier != null) {
            if (!earlier.getReceiptId().equals(receiptId) || !earlier.getAction().equals(action)) {
                throw conflict("This request id already did something else.");
            }
            return state(receiptId);
        }
        if (receipts.find(project, List.of(receiptId)).isEmpty()) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        boolean closed = state(receiptId).closed();
        if (UnbilledReceiptClose.CLOSE.equals(action)) {
            String reason = request.reason() == null ? "" : request.reason().trim();
            if (reason.isEmpty()) {
                throw bad("Say why no invoice will come for it.");
            }
            if (reason.length() > MAX_REASON) {
                throw bad("reason is at most " + MAX_REASON + " characters.");
            }
            if (!invoiced.findAllByReceiptIdIn(List.of(receiptId)).isEmpty()) {
                throw conflict("It is on a purchase invoice already.");
            }
            if (closed) {
                throw conflict("It is closed already.");
            }
            add(project, receiptId, action, reason, requestId);
        } else {
            if (!closed) {
                throw conflict("It is not closed.");
            }
            add(project, receiptId, action, null, requestId);
        }
        return state(receiptId);
    }

    /**
     * Called while a purchase invoice is recorded, under the same lock: a receipt that is billed after all was wrongly closed, so
     * it is opened, and cancelling the invoice brings it back to the list.
     */
    void reopenBilled(String project, Collection<String> receiptIds, String invoiceId, String invoiceNumber) {
        Map<String, UnbilledReceiptClose> closed = closed(project);
        for (String receiptId : receiptIds) {
            if (closed.containsKey(receiptId)) {
                add(project, receiptId, UnbilledReceiptClose.REOPEN, "Recorded on " + invoiceNumber + ".",
                    "billed-" + invoiceId + "-" + receiptId);
            }
        }
    }

    /** By receipt, the row that keeps it closed. */
    Map<String, UnbilledReceiptClose> closed(String project) {
        return closes.findClosed(project).stream()
            .collect(Collectors.toMap(UnbilledReceiptClose::getReceiptId, Function.identity()));
    }

    @Transactional(readOnly = true)
    public ClosedReceiptPageResponse list(String projectId, Integer limit, String cursor) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        List<UnbilledReceiptClose> read = after == null ? closes.findClosedPage(project, Limit.of(size + 1))
            : closes.findClosedAfter(project, after.at(), after.id(), Limit.of(size + 1));
        KeysetCursor.Page<UnbilledReceiptClose> page = KeysetCursor.page(read, size,
            one -> new KeysetCursor(one.getActedAt(), one.getCloseId()));
        Map<String, ReceiptView> told = receipts.find(project, page.rows().stream().map(UnbilledReceiptClose::getReceiptId).toList())
            .stream().collect(Collectors.toMap(ReceiptView::receiptId, Function.identity()));
        return new ClosedReceiptPageResponse(page.rows().stream().filter(one -> told.containsKey(one.getReceiptId())).map(one -> {
            ReceiptView receipt = told.get(one.getReceiptId());
            return new ClosedReceiptPageResponse.Row(
                Candidates.of(receipt, calendar.date(project, receipt.receivedAt().toInstant()), one.getReason()),
                receipt.supplierName(), one.getReason(), one.getActedBy(), one.getActedAt());
        }).toList(), page.nextCursor());
    }

    private UnbilledStateResponse state(String receiptId) {
        UnbilledReceiptClose last = closes.findFirstByReceiptIdOrderBySeqDesc(receiptId).orElse(null);
        boolean closed = last != null && UnbilledReceiptClose.CLOSE.equals(last.getAction());
        return new UnbilledStateResponse(receiptId, closed, closed ? last.getReason() : null);
    }

    private void add(String project, String receiptId, String action, String reason, String requestId) {
        UnbilledReceiptClose row = new UnbilledReceiptClose();
        row.setCloseId(ids.generate());
        row.setProjectId(project);
        row.setReceiptId(receiptId);
        row.setSeq(closes.findFirstByReceiptIdOrderBySeqDesc(receiptId).map(UnbilledReceiptClose::getSeq).orElse(0) + 1);
        row.setAction(action);
        row.setReason(reason);
        row.setRequestId(requestId);
        row.setActedBy(access.requireCurrentUserId());
        row.setActedAt(OffsetDateTime.now());
        closes.saveAndFlush(row);
    }

    private static String required(String value, String name) {
        if (value == null || value.isBlank()) {
            throw bad(name + " is required.");
        }
        return value.trim();
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }

    private static BusinessException conflict(String message) {
        return new BusinessException(ErrorCode.CONFLICT, message);
    }
}
