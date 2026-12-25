package org.myweb.flowmat.domain.billing.application;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.UnbilledCloseManyRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.UnbilledCloseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.ClosedReceiptPageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.UnbilledStateResponse;
import org.myweb.flowmat.domain.billing.domain.entity.InvoicedReceipt;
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
import org.myweb.flowmat.global.util.StorableText;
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
    /** As many as one screen shows of several suppliers; each is checked and written in the one transaction. */
    private static final int MAX_AT_ONCE = 200;
    /** A request id of several closings is followed by ":" and the place of the receipt. */
    private static final int MAX_MANY_REQUEST_ID = MAX_REQUEST_ID - 4;
    private static final int NAMED = 5;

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

    /** Closes all of them with one reason, or none when any cannot be; a repeat answers how they are now. */
    @Transactional
    public List<UnbilledStateResponse> closeMany(UnbilledCloseManyRequest request) {
        if (request == null) {
            throw bad("Send the request.");
        }
        String project = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(project);
        String requestId = Fields.text(required(request.requestId(), "requestId"), "requestId", MAX_MANY_REQUEST_ID);
        if (request.receiptIds() == null || request.receiptIds().isEmpty()) {
            throw bad("Choose the receipts to close.");
        }
        if (request.receiptIds().size() > MAX_AT_ONCE) {
            throw bad("Close at most " + MAX_AT_ONCE + " receipts at once.");
        }
        request.receiptIds().forEach(one -> StorableText.require(one, "receiptIds"));
        // In one order, so that the same receipts asked again are the same request whatever order they came in.
        List<String> wanted = request.receiptIds().stream().map(one -> required(one, "receiptIds")).distinct().sorted().toList();
        closes.lockKey(BillingLock.of(project));
        if (closes.findByProjectIdAndRequestId(project, requestId + ":0").isPresent()) {
            for (int at = 0; at <= wanted.size(); at++) {
                UnbilledReceiptClose earlier = closes.findByProjectIdAndRequestId(project, requestId + ":" + at).orElse(null);
                boolean same = at == wanted.size() ? earlier == null
                    : earlier != null && earlier.getReceiptId().equals(wanted.get(at));
                if (!same) {
                    throw conflict("This request id already did something else.");
                }
            }
            return wanted.stream().map(this::state).toList();
        }
        String reason = Fields.text(request.reason(), "reason", MAX_REASON);
        if (reason == null) {
            throw bad("Say why no invoice will come for it.");
        }
        List<ReceiptView> found = receipts.find(project, wanted);
        if (found.size() != wanted.size()) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        // Which ones stand in the way is said, so that they can be unticked and the rest closed.
        Set<String> billed = invoiced.findAllByReceiptIdIn(wanted).stream().map(InvoicedReceipt::getReceiptId)
            .collect(Collectors.toSet());
        if (!billed.isEmpty()) {
            throw conflict(named(project, found, billed) + " is on a purchase invoice already; nothing was closed.");
        }
        Set<String> closedAlready = new HashSet<>(closed(project).keySet());
        closedAlready.retainAll(wanted);
        if (!closedAlready.isEmpty()) {
            throw conflict(named(project, found, closedAlready) + " is closed already; nothing was closed.");
        }
        for (int at = 0; at < wanted.size(); at++) {
            add(project, wanted.get(at), UnbilledReceiptClose.CLOSE, reason, requestId + ":" + at);
        }
        return wanted.stream().map(this::state).toList();
    }

    /** The order number, item and day of up to {@value #NAMED} of those receipts, and how many more there are. */
    private String named(String project, List<ReceiptView> found, Set<String> ids) {
        List<String> names = found.stream().filter(one -> ids.contains(one.receiptId()))
            .map(one -> one.orderNumber() + " " + one.itemCode() + " (" + calendar.date(project, one.receivedAt().toInstant()) + ")")
            .toList();
        String shown = String.join(", ", names.subList(0, Math.min(NAMED, names.size())));
        return names.size() > NAMED ? shown + " +" + (names.size() - NAMED) : shown;
    }

    private UnbilledStateResponse act(String receiptId, UnbilledCloseRequest request, String action) {
        if (request == null) {
            throw bad("Send the request.");
        }
        String project = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(project);
        StorableText.require(receiptId, "receiptId");
        String requestId = Fields.text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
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
            String reason = Fields.text(request.reason(), "reason", MAX_REASON);
            if (reason == null) {
                throw bad("Say why no invoice will come for it.");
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
