package org.myweb.flowmat.domain.billing.application;

import org.myweb.flowmat.domain.billing.domain.entity.SupplierRefund;
import org.myweb.flowmat.domain.billing.repository.SupplierRefundRepository;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.BankDepositImportRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.CustomerPaymentRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.BankDepositImportResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.BankDepositImportResponse.Candidate;
import org.myweb.flowmat.domain.billing.api.dto.response.BankDepositImportResponse.RowResult;
import org.myweb.flowmat.domain.billing.api.dto.response.CustomerPaymentResponse;
import org.myweb.flowmat.domain.billing.domain.entity.BankDepositorMemory;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Bank statement deposits as customer payments (docs/architecture/adr/ADR-073-bank-deposits.md). Each row is matched to an active
 * customer by what was remembered for the depositor's name (ADR-093) or by the name itself, or to the one the screen chose, and recorded as a bank transfer that pays the customer's
 * invoices falling due first (ADR-057 decision 3). A row's request id comes from what it says, so the same file sent again records
 * nothing twice.
 */
@Service
@RequiredArgsConstructor
public class BankDepositImportService {
    static final int MAX_ROWS = 1000;
    private static final int MAX_REFERENCE = 100;
    private static final Pattern DATE = Pattern.compile("^(\\d{4})[-./]?(\\d{1,2})[-./]?(\\d{1,2})");
    private static final Pattern COMPANY_MARKS = Pattern.compile("\\(주\\)|㈜|주식회사|\\(유\\)|유한회사|\\(사\\)|사단법인");

    private final CustomerPaymentService payments;
    private final CustomerPaymentRepository recorded;
    private final PartnerQuery partners;
    private final ClosedMonths closedMonths;
    private final ProjectAccess access;
    private final DepositorMemories memories;
    private final SupplierRefundRepository supplierRefunds;
    private final SalesInvoiceRepository invoices;

    @Transactional
    public BankDepositImportResponse importDeposits(BankDepositImportRequest request) {
        if (request == null || request.rows() == null) {
            throw bad("Send the deposits.");
        }
        if (request.projectId() == null || request.projectId().isBlank()) {
            throw bad("projectId is required.");
        }
        String project = request.projectId().trim();
        access.requireProjectWriteAccess(project);
        if (request.rows().isEmpty()) {
            throw bad("The file has no deposits.");
        }
        if (request.rows().size() > MAX_ROWS) {
            throw bad("Send at most " + MAX_ROWS + " deposits at a time.");
        }
        boolean dryRun = !Boolean.FALSE.equals(request.dryRun());
        List<PartnerView> customers = partners.list(project).stream().filter(one -> one.customer() && one.active()).toList();
        // Before the memory is read, so two imports never both add the same pairing.
        if (!dryRun) {
            invoices.lockKey(BillingLock.of(project));
        }
        Map<String, List<BankDepositorMemory>> remembered = memories.byKey(project);
        Optional<YearMonth> closed = closedMonths.through(project);
        // Money received that was there before this file, on the file's days; a cancelled payment received none.
        Map<String, List<CustomerPayment>> there = new HashMap<>();
        List<LocalDate> days = request.rows().stream().map(row -> date(row == null ? null : row.receivedOn()))
            .filter(Objects::nonNull).sorted().toList();
        for (CustomerPayment one : days.isEmpty() ? List.<CustomerPayment>of()
            : recorded.findAllByProjectIdAndReceivedOnBetween(project, days.get(0), days.get(days.size() - 1))) {
            if (CustomerPayment.RECORDED.equals(one.getStatus())) {
                there.computeIfAbsent(sameKey(one.getPartnerId(), one.getReceivedOn(), one.getAmount()), unused -> new ArrayList<>())
                    .add(one);
            }
        }
        // Money a supplier gave back is money received too: entered as a supplier refund, it is not an advance as well (ADR-107).
        Map<String, List<String>> givenBack = new HashMap<>();
        for (SupplierRefund one : supplierRefunds.findAllByProjectId(project)) {
            if (one.recorded() && !"cash".equals(one.getMethod())) {
                givenBack.computeIfAbsent(sameKey(one.getPartnerId(), one.getRefundedOn(), one.getAmount()), unused -> new ArrayList<>())
                    .add(one.getRefundNumber());
            }
        }
        Map<String, Integer> seen = new HashMap<>();
        Set<String> fromThisFile = new HashSet<>();
        List<String> requestIds = new ArrayList<>();
        for (BankDepositImportRequest.Row row : request.rows()) {
            LocalDate on = date(row == null ? null : row.receivedOn());
            BigDecimal amount = Allocations.won(amount(row == null ? null : row.amount()));
            if (on == null || amount == null) {
                requestIds.add(null);
                continue;
            }
            String memo = trimmed(row.memo());
            // The same deposit twice in one file is two deposits; the count keeps their request ids apart.
            String key = on + "|" + amount.toPlainString() + "|" + normalized(trimmed(row.depositor())) + "|" + (memo == null ? "" : memo);
            String requestId = "bank-" + digest(project + "|" + key + "|" + seen.merge(key, 1, Integer::sum));
            requestIds.add(requestId);
            fromThisFile.add(requestId);
        }
        List<RowResult> results = new ArrayList<>();
        int matched = 0;
        int done = 0;
        int already = 0;
        int unmatched = 0;
        int errors = 0;
        for (int i = 0; i < request.rows().size(); i++) {
            BankDepositImportRequest.Row row = request.rows().get(i);
            int number = i + 1;
            String depositor = trimmed(row == null ? null : row.depositor());
            String memo = trimmed(row == null ? null : row.memo());
            LocalDate on = date(row == null ? null : row.receivedOn());
            BigDecimal amount = Allocations.won(amount(row == null ? null : row.amount()));
            String requestId = requestIds.get(i);
            if (requestId == null) {
                errors++;
                results.add(new RowResult(number, on, amount, depositor, "error", null, null, List.of(), null,
                    on == null ? "The date cannot be read; write it like 2041-09-01." : "The amount is whole won, more than 0.", false, false,
                    null));
                continue;
            }
            var earlier = recorded.findByProjectIdAndRequestId(project, requestId);
            if (earlier.isPresent()) {
                already++;
                results.add(new RowResult(number, on, amount, depositor, "already", earlier.get().getPartnerId(),
                    earlier.get().getPartnerName(), List.of(), earlier.get().getPaymentNumber(), "Recorded from an earlier file.",
                    false, false, null));
                continue;
            }
            if (ClosedMonths.holds(closed, on)) {
                errors++;
                results.add(new RowResult(number, on, amount, depositor, "error", null, null, List.of(), null,
                    ClosedMonths.refusal(closed.get()), false, false, null));
                continue;
            }
            if (!dryRun && Boolean.TRUE.equals(row.skip())) {
                results.add(new RowResult(number, on, amount, depositor, "skipped", null, null, List.of(), null, null, false, false,
                    null));
                continue;
            }
            String name = normalized(depositor);
            List<BankDepositorMemory> memory = remembered.getOrDefault(name, List.of());
            String chosen = trimmed(row.partnerId());
            // Memory picks ahead only on the check, for the person to see; recording takes what the screen sent.
            Match match = dryRun ? match(customers, depositor, chosen, memory)
                : unrecalled(unconfirmed(match(customers, depositor, chosen, List.of())), chosen, memory);
            if (match.error() != null) {
                errors++;
                results.add(new RowResult(number, on, amount, depositor, "error", null, null, List.of(), null, match.error(), false, false, null));
                continue;
            }
            if (match.customer() == null) {
                unmatched++;
                results.add(new RowResult(number, on, amount, depositor, match.candidates().isEmpty() ? "unmatched" : "ambiguous",
                    null, null, match.candidates(), null, match.candidates().isEmpty()
                        ? "No customer has this name; choose one." : "More than one customer could be it; choose one.", false, false,
                        null));
                continue;
            }
            PartnerView customer = match.customer();
            String paid = there.getOrDefault(sameKey(customer.partnerId(), on, amount), List.of()).stream()
                .filter(one -> !fromThisFile.contains(one.getRequestId()))
                .map(CustomerPayment::getPaymentNumber).min(DocumentNumbers.ORDER).orElse(null);
            String duplicate = paid != null ? paid : givenBack.getOrDefault(sameKey(customer.partnerId(), on, amount), List.of()).stream()
                .min(DocumentNumbers.ORDER).orElse(null);
            if (dryRun) {
                matched++;
                results.add(new RowResult(number, on, amount, depositor, "match", customer.partnerId(), customer.partnerName(),
                    List.of(), null, match.note(), match.remembered(), match.confirm(), duplicate));
                continue;
            }
            if (duplicate != null && !Boolean.TRUE.equals(row.allowDuplicate())) {
                results.add(new RowResult(number, on, amount, depositor, "duplicate", customer.partnerId(), customer.partnerName(),
                    List.of(), null, paid != null ? duplicate + " already has this amount from this customer on this day."
                        : duplicate + " already records this money back from the supplier.", false, false, duplicate));
                continue;
            }
            CustomerPaymentResponse payment = payments.record(new CustomerPaymentRequest(project, customer.partnerId(), on, amount,
                "bank_transfer", reference(depositor, memo), null, null, requestId));
            done++;
            // A person's pick is one the name alone would not have made, or one that differs from what was remembered.
            if (chosen != null) {
                PartnerView byName = match(customers, depositor, null, List.of()).customer();
                boolean other = !memory.isEmpty() && memory.stream().noneMatch(one -> one.getPartnerId().equals(chosen));
                if (byName == null || !byName.partnerId().equals(chosen) || other) {
                    memories.remember(project, remembered, name, depositor == null ? "" : depositor, chosen);
                }
            }
            results.add(new RowResult(number, on, amount, depositor, "recorded", customer.partnerId(), customer.partnerName(),
                List.of(), payment.paymentNumber(), match.note(), match.remembered(), match.confirm(), duplicate));
        }
        return new BankDepositImportResponse(dryRun, matched, done, already, unmatched, errors, results);
    }

    /** {@code confirm} marks a suggestion weaker than the whole name: it is recorded only when the screen sends it back. */
    private record Match(PartnerView customer, List<Candidate> candidates, String note, String error, boolean remembered,
                         boolean confirm) {
        Match(PartnerView customer, List<Candidate> candidates, String note, String error) {
            this(customer, candidates, note, error, false, false);
        }
    }

    /** On recording, a suggestion nobody sent back waits to be chosen. */
    private static Match unconfirmed(Match match) {
        return match.confirm()
            ? new Match(null, List.of(new Candidate(match.customer().partnerId(), match.customer().partnerName())), null, null)
            : match;
    }

    /**
     * A pick by name alone is not recorded by itself where a person tied that name to someone else, or to several: then the
     * row waits to be chosen.
     */
    private static Match unrecalled(Match byName, String chosen, List<BankDepositorMemory> memory) {
        if (chosen != null || byName.customer() == null || memory.isEmpty()
            || memory.size() == 1 && memory.get(0).getPartnerId().equals(byName.customer().partnerId())) {
            return byName;
        }
        return new Match(null, List.of(), null, null);
    }

    /**
     * The customer chosen; else the one remembered for the name, or those, to choose from, when the name was tied to several;
     * else the one whose name is the depositor's, or the only one whose name holds it or is held by it. A switched-off customer
     * is never picked.
     */
    private static Match match(List<PartnerView> customers, String depositor, String chosen, List<BankDepositorMemory> memory) {
        if (chosen != null) {
            return customers.stream().filter(one -> one.partnerId().equals(chosen)).findFirst()
                .map(one -> new Match(one, List.of(), "Chosen on the screen.", null))
                .orElseGet(() -> new Match(null, List.of(), null, "Choose an active customer of this project."));
        }
        String name = normalized(depositor);
        if (name.isEmpty()) {
            return new Match(null, List.of(), null, null);
        }
        List<PartnerView> tied = customers.stream()
            .filter(one -> memory.stream().anyMatch(row -> row.getPartnerId().equals(one.partnerId()))).toList();
        if (memory.size() == 1 && tied.size() == 1) {
            // Where the name alone says the same, it is an ordinary match; only what memory adds needs a person's yes.
            Match byName = match(customers, depositor, null, List.of());
            return byName.customer() != null && byName.customer().partnerId().equals(tied.get(0).partnerId()) ? byName
                : new Match(tied.get(0), List.of(), "Remembered from an earlier choice; confirm it.", null, true, true);
        }
        if (memory.size() > 1 && !tied.isEmpty()) {
            return new Match(null, tied.stream().map(one -> new Candidate(one.partnerId(), one.partnerName())).toList(), null, null);
        }
        List<PartnerView> same = customers.stream().filter(one -> normalized(one.partnerName()).equals(name)).toList();
        if (same.size() == 1) {
            return new Match(same.get(0), List.of(), null, null);
        }
        List<PartnerView> near = same.size() > 1 ? same : name.length() < 2 ? List.of() : customers.stream().filter(one -> {
            String other = normalized(one.partnerName());
            return other.length() >= 2 && (other.contains(name) || name.contains(other));
        }).toList();
        if (near.size() == 1) {
            return new Match(near.get(0), List.of(), "Matched by part of the name; check it.", null, false, true);
        }
        return new Match(null, near.stream().map(one -> new Candidate(one.partnerId(), one.partnerName())).toList(), null, null);
    }

    private static String sameKey(String partnerId, LocalDate on, BigDecimal amount) {
        return partnerId + "|" + on + "|" + amount.stripTrailingZeros().toPlainString();
    }

    /** A name to compare: no company marks such as (주) or 주식회사, no spaces or punctuation, lower case. */
    static String normalized(String name) {
        if (name == null) {
            return "";
        }
        String plain = Normalizer.normalize(name, Normalizer.Form.NFKC);
        return COMPANY_MARKS.matcher(plain).replaceAll("").toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", "");
    }

    static LocalDate date(String typed) {
        if (typed == null) {
            return null;
        }
        Matcher found = DATE.matcher(typed.trim());
        if (!found.find()) {
            return null;
        }
        try {
            return LocalDate.of(Integer.parseInt(found.group(1)), Integer.parseInt(found.group(2)), Integer.parseInt(found.group(3)));
        } catch (DateTimeException wrong) {
            return null;
        }
    }

    static BigDecimal amount(String typed) {
        if (typed == null) {
            return null;
        }
        String plain = typed.replace(",", "").replace("원", "").replace("₩", "").trim();
        if (!plain.matches("\\d{1,16}(\\.0+)?")) {
            return null;
        }
        return new BigDecimal(plain);
    }

    static String reference(String depositor, String memo) {
        String text = depositor == null ? memo : memo == null ? depositor : depositor + " · " + memo;
        return text == null ? null : text.length() > MAX_REFERENCE ? text.substring(0, MAX_REFERENCE) : text;
    }

    static String trimmed(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    static String digest(String text) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash).substring(0, 40);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
