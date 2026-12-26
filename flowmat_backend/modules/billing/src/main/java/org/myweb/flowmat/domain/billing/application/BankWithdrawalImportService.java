package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.BankWithdrawalImportRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.SupplierPaymentRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.BankDepositImportResponse.Candidate;
import org.myweb.flowmat.domain.billing.api.dto.response.BankWithdrawalImportResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.BankWithdrawalImportResponse.WithdrawalResult;
import org.myweb.flowmat.domain.billing.api.dto.response.SupplierPaymentResponse;
import org.myweb.flowmat.domain.billing.domain.entity.BankPayeeMemory;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Bank statement withdrawals as supplier payments (docs/architecture/adr/ADR-095-bank-withdrawals.md). A statement's withdrawals
 * hold wages, fees and taxes too, so nothing is recorded that a person did not pick: the check matches each payee to an active
 * supplier by name, and recording takes only the rows the screen sends back with a supplier. A payment pays the supplier's
 * invoices falling due first (ADR-058 decision 5). A row's request id comes from what it says, as for deposits (ADR-073). A
 * supplier a person picked for a payee name that is not theirs is suggested the next time (ADR-097).
 */
@Service
@RequiredArgsConstructor
public class BankWithdrawalImportService {
    private final SupplierPaymentService payments;
    private final SupplierPaymentRepository recorded;
    private final PartnerQuery partners;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final SalesInvoiceRepository locks;
    private final PayeeMemories memories;

    @Transactional
    public BankWithdrawalImportResponse importWithdrawals(BankWithdrawalImportRequest request) {
        if (request == null || request.projectId() == null || request.projectId().isBlank()) {
            throw bad("projectId is required.");
        }
        String project = request.projectId().trim();
        // Access first: what is wrong with a body is told only to someone who may write here.
        access.requireProjectWriteAccess(project);
        if (request.rows() == null) {
            throw bad("Send the withdrawals.");
        }
        if (request.rows().isEmpty()) {
            throw bad("The file has no withdrawals.");
        }
        if (request.rows().size() > BankDepositImportService.MAX_ROWS) {
            throw bad("Send at most " + BankDepositImportService.MAX_ROWS + " withdrawals at a time.");
        }
        boolean dryRun = !Boolean.FALSE.equals(request.dryRun());
        List<PartnerView> suppliers = partners.list(project).stream().filter(one -> one.supplier() && one.active()).toList();
        // Held before the payments are read, so two people recording at once see each other's.
        if (!dryRun) {
            locks.lockKey(BillingLock.of(project));
        }
        // Money paid that was there before this file: an offset moves none, a cancelled payment paid none.
        Map<String, List<SupplierPayment>> there = new HashMap<>();
        for (SupplierPayment one : recorded.findAllByProjectId(project)) {
            if (SupplierPayment.RECORDED.equals(one.getStatus()) && !"offset".equals(one.getMethod())) {
                there.computeIfAbsent(sameKey(one.getPartnerId(), one.getPaidOn(), one.getAmount()), unused -> new ArrayList<>())
                    .add(one);
            }
        }
        Map<String, List<BankPayeeMemory>> remembered = memories.byKey(project);
        Optional<YearMonth> closed = closedMonths.through(project);
        Map<String, Integer> seen = new HashMap<>();
        Set<String> fromThisFile = new HashSet<>();
        List<String> requestIds = new ArrayList<>();
        for (BankWithdrawalImportRequest.WithdrawalRow row : request.rows()) {
            LocalDate on = BankDepositImportService.date(row == null ? null : row.paidOn());
            BigDecimal amount = Allocations.won(BankDepositImportService.amount(row == null ? null : row.amount()));
            if (on == null || amount == null) {
                requestIds.add(null);
                continue;
            }
            String memo = BankDepositImportService.trimmed(row.memo());
            // The same withdrawal twice in one file is two payments; the count keeps their request ids apart.
            String key = on + "|" + amount.toPlainString() + "|" + BankDepositImportService.normalized(
                BankDepositImportService.trimmed(row.payee())) + "|" + (memo == null ? "" : memo);
            String requestId = "bankout-" + BankDepositImportService.digest(project + "|" + key + "|" + seen.merge(key, 1, Integer::sum));
            requestIds.add(requestId);
            fromThisFile.add(requestId);
        }
        List<WithdrawalResult> results = new ArrayList<>();
        int matched = 0;
        int done = 0;
        int already = 0;
        int unmatched = 0;
        int errors = 0;
        for (int i = 0; i < request.rows().size(); i++) {
            BankWithdrawalImportRequest.WithdrawalRow row = request.rows().get(i);
            int number = i + 1;
            String payee = BankDepositImportService.trimmed(row == null ? null : row.payee());
            LocalDate on = BankDepositImportService.date(row == null ? null : row.paidOn());
            BigDecimal amount = Allocations.won(BankDepositImportService.amount(row == null ? null : row.amount()));
            String requestId = requestIds.get(i);
            if (requestId == null) {
                errors++;
                results.add(new WithdrawalResult(number, on, amount, payee, "error", null, null, List.of(), null,
                    on == null ? "The date cannot be read; write it like 2041-09-01." : "The amount is whole won, more than 0.",
                    false, null, false));
                continue;
            }
            var earlier = recorded.findByProjectIdAndRequestId(project, requestId);
            if (earlier.isPresent()) {
                already++;
                results.add(new WithdrawalResult(number, on, amount, payee, "already", earlier.get().getPartnerId(),
                    earlier.get().getPartnerName(), List.of(), earlier.get().getPaymentNumber(), "Recorded from an earlier file.",
                    false, null, false));
                continue;
            }
            if (ClosedMonths.holds(closed, on)) {
                errors++;
                results.add(new WithdrawalResult(number, on, amount, payee, "error", null, null, List.of(), null,
                    ClosedMonths.refusal(closed.get()), false, null, false));
                continue;
            }
            String chosen = BankDepositImportService.trimmed(row.partnerId());
            String name = BankDepositImportService.normalized(payee);
            List<BankPayeeMemory> memory = remembered.getOrDefault(name, List.of());
            Match match = match(suppliers, payee, chosen, memory);
            if (match.error() != null) {
                errors++;
                results.add(new WithdrawalResult(number, on, amount, payee, "error", null, null, List.of(), null, match.error(), false, null, false));
                continue;
            }
            PartnerView supplier = match.supplier();
            String duplicate = supplier == null ? null
                : there.getOrDefault(sameKey(supplier.partnerId(), on, amount), List.of()).stream()
                    .filter(one -> !fromThisFile.contains(one.getRequestId()))
                    .map(SupplierPayment::getPaymentNumber).min(DocumentNumbers.ORDER).orElse(null);
            if (dryRun) {
                if (supplier == null) {
                    unmatched++;
                    results.add(new WithdrawalResult(number, on, amount, payee, match.candidates().isEmpty() ? "unmatched" : "ambiguous",
                        null, null, match.candidates(), null, match.candidates().isEmpty()
                            ? "No supplier has this name; choose one." : "More than one supplier could be it; choose one.", false, null,
                        false));
                } else {
                    matched++;
                    results.add(new WithdrawalResult(number, on, amount, payee, "match", supplier.partnerId(), supplier.partnerName(),
                        List.of(), null, match.note(), match.confirm(), duplicate,
                        match.remembered()));
                }
                continue;
            }
            // Only what the person picked: a name alone records nothing.
            if (chosen == null) {
                unmatched++;
                results.add(new WithdrawalResult(number, on, amount, payee, "skipped", null, null, List.of(), null, null, false, null,
                    false));
                continue;
            }
            if (duplicate != null && !Boolean.TRUE.equals(row.allowDuplicate())) {
                results.add(new WithdrawalResult(number, on, amount, payee, "duplicate", supplier.partnerId(), supplier.partnerName(),
                    List.of(), null, duplicate + " already paid this supplier this amount on this day.", false, duplicate, false));
                continue;
            }
            SupplierPaymentResponse payment = payments.record(new SupplierPaymentRequest(project, supplier.partnerId(), on, amount,
                "bank_transfer", BankDepositImportService.reference(payee, BankDepositImportService.trimmed(row.memo())), null, null,
                requestId, null, null));
            done++;
            // Remembered when the person's pick says more than the names do: the payee is not the supplier's own name, or the
            // name was tied to someone else before.
            if (!name.isEmpty() && (!BankDepositImportService.normalized(supplier.partnerName()).equals(name)
                || !memory.isEmpty() && memory.stream().noneMatch(one -> one.getPartnerId().equals(chosen)))) {
                memories.remember(project, remembered, name, payee, chosen);
            }
            results.add(new WithdrawalResult(number, on, amount, payee, "recorded", supplier.partnerId(), supplier.partnerName(),
                List.of(), payment.paymentNumber(), match.note(), false, duplicate, false));
        }
        return new BankWithdrawalImportResponse(dryRun, matched, done, already, unmatched, errors, results);
    }

    private record Match(PartnerView supplier, List<Candidate> candidates, String note, String error, boolean confirm,
                         boolean remembered) {
        Match(PartnerView supplier, List<Candidate> candidates, String note, String error, boolean confirm) {
            this(supplier, candidates, note, error, confirm, false);
        }
    }

    /**
     * The supplier chosen; else the only one whose name is the payee's, which waits for a person when the name was tied only to
     * others; else the one remembered for the name, or those, to choose from, when it was tied to several; else the only one
     * whose name holds it or is held by it. All but a whole-name match are suggestions. A switched-off supplier is never picked.
     */
    private static Match match(List<PartnerView> suppliers, String payee, String chosen, List<BankPayeeMemory> memory) {
        if (chosen != null) {
            return suppliers.stream().filter(one -> one.partnerId().equals(chosen)).findFirst()
                .map(one -> new Match(one, List.of(), "Chosen on the screen.", null, false))
                .orElseGet(() -> new Match(null, List.of(), null, "Choose an active supplier of this project.", false));
        }
        String name = BankDepositImportService.normalized(payee);
        if (name.isEmpty()) {
            return new Match(null, List.of(), null, null, false);
        }
        List<PartnerView> same = suppliers.stream()
            .filter(one -> BankDepositImportService.normalized(one.partnerName()).equals(name)).toList();
        if (same.size() == 1) {
            boolean otherwise = !memory.isEmpty()
                && memory.stream().noneMatch(one -> one.getPartnerId().equals(same.get(0).partnerId()));
            return new Match(same.get(0), List.of(),
                otherwise ? "Another supplier was chosen for this name before; check it." : null, null, otherwise);
        }
        List<PartnerView> tied = suppliers.stream()
            .filter(one -> memory.stream().anyMatch(row -> row.getPartnerId().equals(one.partnerId()))).toList();
        if (memory.size() == 1 && tied.size() == 1) {
            return new Match(tied.get(0), List.of(), "Remembered from an earlier choice; confirm it.", null, true, true);
        }
        if (tied.size() > 1) {
            return new Match(null, tied.stream().map(one -> new Candidate(one.partnerId(), one.partnerName())).toList(), null, null,
                false);
        }
        List<PartnerView> near = same.size() > 1 ? same : name.length() < 2 ? List.of() : suppliers.stream().filter(one -> {
            String other = BankDepositImportService.normalized(one.partnerName());
            return other.length() >= 2 && (other.contains(name) || name.contains(other));
        }).toList();
        if (near.size() == 1) {
            return new Match(near.get(0), List.of(), "Matched by part of the name; check it.", null, true);
        }
        return new Match(null, near.stream().map(one -> new Candidate(one.partnerId(), one.partnerName())).toList(), null, null, false);
    }

    private static String sameKey(String partnerId, LocalDate on, BigDecimal amount) {
        return partnerId + "|" + on + "|" + amount.stripTrailingZeros().toPlainString();
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
