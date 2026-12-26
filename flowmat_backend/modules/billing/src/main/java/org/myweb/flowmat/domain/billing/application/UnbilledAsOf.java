package org.myweb.flowmat.domain.billing.application;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNote;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.UnbilledReceiptClose;
import org.myweb.flowmat.domain.billing.repository.InvoiceReceiptRow;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceLineRepository;
import org.myweb.flowmat.domain.billing.repository.UnbilledReceiptCloseRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.springframework.stereotype.Component;

/**
 * What the billing records said of receipts on a day (ADR-101, as of a day). A document counts from its own date, and a cancelled
 * one stops on the day it was cancelled, never before its date, as on the partner ledger (ADR-099).
 */
@Component
@RequiredArgsConstructor
class UnbilledAsOf {
    private static final String BILLED = "billed-";

    private final PurchaseInvoiceLineRepository invoiceLines;
    private final PurchaseCreditNoteRepository creditNotes;
    private final UnbilledReceiptCloseRepository closes;
    private final ProjectCalendarQuery calendar;

    /** The receipts on a purchase invoice on that day, and those closed by a person. */
    record Standing(Set<String> billed, Set<String> closed) {
    }

    Standing on(String project, LocalDate day) {
        // An invoice whose receipts a credit note had let go by then holds none of them (ADR-107 decision 5).
        Set<String> freed = creditNotes.findAllByProjectId(project).stream()
            .filter(one -> one.isFreesReceipts() && stood(project, one.getIssueDate(),
                PurchaseCreditNote.CANCELLED.equals(one.getStatus()), one.getCancelledAt(), day))
            .map(PurchaseCreditNote::getInvoiceId).collect(Collectors.toSet());
        List<InvoiceReceiptRow> rows = invoiceLines.findBilledUpTo(project, day);
        Set<String> billed = rows.stream()
            .filter(one -> !freed.contains(one.invoiceId()) && stood(project, one.issueDate(),
                PurchaseInvoice.CANCELLED.equals(one.status()), one.cancelledAt(), day))
            .map(InvoiceReceiptRow::receiptId).collect(Collectors.toSet());
        return new Standing(billed, closedOn(project, day));
    }

    private boolean stood(String project, LocalDate dated, boolean cancelled, OffsetDateTime cancelledAt, LocalDate day) {
        if (dated.isAfter(day)) {
            return false;
        }
        if (!cancelled) {
            return true;
        }
        LocalDate on = calendar.date(project, cancelledAt.toInstant());
        return (on.isBefore(dated) ? dated : on).isAfter(day);
    }

    private Set<String> closedOn(String project, LocalDate day) {
        List<UnbilledReceiptClose> rows = closes.findAllByProjectIdOrderBySeqAsc(project);
        if (rows.isEmpty()) {
            return Set.of();
        }
        // The dates of all invoices, also later ones: a reopening written for one is dated as the invoice is.
        Map<String, LocalDate> dated = new HashMap<>();
        invoiceLines.findBilledUpTo(project, LocalDate.of(9999, 12, 31))
            .forEach(one -> dated.put(one.invoiceId(), one.issueDate()));
        Map<String, LocalDate> last = new HashMap<>();
        Set<String> closed = new HashSet<>();
        for (UnbilledReceiptClose row : rows) {
            LocalDate on = calendar.date(project, row.getActedAt().toInstant());
            if (UnbilledReceiptClose.REOPEN.equals(row.getAction())) {
                LocalDate invoiced = dated.get(billedOn(row));
                LocalDate before = last.get(row.getReceiptId());
                if (invoiced != null) {
                    on = before != null && invoiced.isBefore(before) ? before : invoiced;
                }
            }
            last.put(row.getReceiptId(), on);
            if (on.isAfter(day)) {
                continue;
            }
            if (UnbilledReceiptClose.CLOSE.equals(row.getAction())) {
                closed.add(row.getReceiptId());
            } else {
                closed.remove(row.getReceiptId());
            }
        }
        return closed;
    }

    /** The invoice a reopening was written for when recording it (ADR-106 decision 5), from its request id; else null. */
    private static String billedOn(UnbilledReceiptClose row) {
        String id = row.getRequestId();
        String receipt = "-" + row.getReceiptId();
        return id.startsWith(BILLED) && id.endsWith(receipt) ? id.substring(BILLED.length(), id.length() - receipt.length()) : null;
    }
}
