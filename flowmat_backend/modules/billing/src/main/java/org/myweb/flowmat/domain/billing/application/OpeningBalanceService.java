package org.myweb.flowmat.domain.billing.application;

import static org.myweb.flowmat.domain.billing.application.Fields.bad;
import static org.myweb.flowmat.domain.billing.application.Fields.conflict;
import static org.myweb.flowmat.domain.billing.application.Fields.now;
import static org.myweb.flowmat.domain.billing.application.Fields.required;
import static org.myweb.flowmat.domain.billing.application.Fields.text;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.OpeningBalancesRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.OpeningBalanceResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.OpeningBalancesResponse;
import org.myweb.flowmat.domain.billing.domain.entity.BillingProfile;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.repository.BillingProfileRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerKey;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * What customers owed and what was owed to suppliers before the company moved in
 * (docs/architecture/adr/ADR-126-opening-balances.md). Each is kept as an invoice with no lines, so payments, aging, the ledger, the
 * credit limit and cancelling need nothing of their own; no shipment, receipt, sale or tax is made up for it.
 */
@Service
@RequiredArgsConstructor
public class OpeningBalanceService {
    private static final int MAX_ROWS = 1000;
    private static final int MAX_REFERENCE = 50;
    private static final int MAX_NOTE = 500;
    /** The request id of an entry is followed by ":" and the row, in the 100 an invoice keeps. */
    private static final int MAX_REQUEST_ID = 90;
    /** No tax is worked out of an opening balance; the type an invoice must have is the one without any. */
    private static final String NO_TAX = "exempt";

    private final SalesInvoiceRepository salesInvoices;
    private final PurchaseInvoiceRepository purchaseInvoices;
    private final PurchaseCreditNoteRepository purchaseCreditNotes;
    private final BillingProfileRepository profiles;
    private final SalesInvoiceService sales;
    private final PurchaseInvoiceService purchases;
    private final PartnerQuery partners;
    private final ClosedMonths closedMonths;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** One side's opening balances, newest first, cancelled ones too. */
    @Transactional(readOnly = true)
    public List<OpeningBalanceResponse> list(String projectId, String side) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        Stream<OpeningBalanceResponse> found = receivable(side)
            ? sales.responses(salesInvoices.findAllByProjectId(project).stream().filter(SalesInvoice::isOpening).toList()).stream()
                .map(one -> new OpeningBalanceResponse(one.invoiceId(), one.invoiceNumber(), one.partnerId(), one.partnerName(),
                    one.issueDate(), one.dueDate(), one.totalAmount(), one.balance(), one.openingReference(), one.note(),
                    SalesInvoice.CANCELLED.equals(one.status()), one.cancelReason()))
            : purchases.responses(purchaseInvoices.findAllByProjectId(project).stream().filter(PurchaseInvoice::isOpening).toList()).stream()
                .map(one -> new OpeningBalanceResponse(one.invoiceId(), one.invoiceNumber(), one.partnerId(), one.partnerName(),
                    one.issueDate(), one.dueDate(), one.totalAmount(), one.balance(), one.supplierInvoiceNumber(), one.note(),
                    PurchaseInvoice.CANCELLED.equals(one.status()), one.cancelReason()));
        return found.sorted(Comparator.comparing(OpeningBalanceResponse::number, DocumentNumbers.ORDER).reversed()).toList();
    }

    /** A row that can be entered. */
    private record Plan(PartnerKey partner, BigDecimal amount, LocalDate date, LocalDate dueDate, String reference, String note) {
    }

    /** An opening balance or, on the payable side, any document that holds one of the supplier's numbers. */
    private record Standing(String number, String requestId, String partnerId, BigDecimal amount, LocalDate date, LocalDate dueDate,
                            String reference, boolean opening) {
        boolean same(Plan plan) {
            return opening && partnerId.equals(plan.partner().partnerId()) && amount.compareTo(plan.amount()) == 0
                && date.equals(plan.date()) && dueDate.equals(plan.dueDate())
                && (reference == null ? plan.reference() == null : reference.equalsIgnoreCase(plan.reference()));
        }

        boolean holds(Plan plan) {
            return reference != null && partnerId.equals(plan.partner().partnerId()) && reference.equalsIgnoreCase(plan.reference());
        }
    }

    /**
     * Enters every row that can be and tells of each. A row that stands already is not entered again, whoever entered it, so the same
     * sheet twice, or from two people at once, comes to the same balances: all is checked and written under the billing lock.
     */
    @Transactional
    public OpeningBalancesResponse enter(OpeningBalancesRequest request) {
        if (request == null) {
            throw bad("Send the opening balances.");
        }
        String project = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(project);
        boolean receivable = receivable(request.side());
        String requestId = request.dryRun() ? null : text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        if (request.asOf() == null) {
            throw bad("asOf is required.");
        }
        List<OpeningBalancesRequest.Row> rows = request.rows() == null ? List.of() : request.rows();
        if (rows.isEmpty()) {
            throw bad("There are no opening balances to enter.");
        }
        if (rows.size() > MAX_ROWS) {
            throw bad("Enter at most " + MAX_ROWS + " opening balances at a time.");
        }
        if (!request.dryRun()) {
            salesInvoices.lockKey(BillingLock.of(project));
        }
        if (request.asOf().isAfter(calendar.today(project))) {
            throw bad("asOf cannot be after today.");
        }
        BillingProfile company = profiles.findById(project).orElse(null);
        if (receivable && company == null && !request.dryRun()) {
            throw conflict("Enter the company's business details before entering what customers owe.");
        }
        Names names = new Names(partners.keys(project));
        Map<String, Integer> terms = partners.paymentTermsDays(project);
        Optional<YearMonth> closed = closedMonths.through(project);
        List<Standing> standing = new ArrayList<>(receivable ? standingReceivables(project) : standingPayables(project));
        // Cancelled ones too: an id is used once, whatever came of it.
        Set<String> used = (receivable ? salesInvoices.findAllByProjectId(project).stream().map(SalesInvoice::getRequestId)
            : purchaseInvoices.findAllByProjectId(project).stream().map(PurchaseInvoice::getRequestId)).collect(Collectors.toSet());
        long count = receivable ? salesInvoices.countByProjectIdAndOpening(project, true)
            : purchaseInvoices.countByProjectIdAndOpening(project, true);
        List<SalesInvoice> newSales = new ArrayList<>();
        List<PurchaseInvoice> newPurchases = new ArrayList<>();
        List<OpeningBalancesResponse.Row> told = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        int entered = 0;
        int refused = 0;
        for (int at = 0; at < rows.size(); at++) {
            OpeningBalancesRequest.Row row = rows.get(at);
            int number = at + 1;
            Plan plan;
            try {
                plan = plan(row, receivable, request.asOf(), names, terms, closed);
            } catch (BusinessException problem) {
                refused++;
                told.add(new OpeningBalancesResponse.Row(number, "refused", null, row == null ? null : shown(row), null, null, null, null,
                    null, problem.getMessage()));
                continue;
            }
            if (plan == null) {
                told.add(new OpeningBalancesResponse.Row(number, "nothing", null, shown(row), BigDecimal.ZERO, null, null, null, null, null));
                continue;
            }
            String rowRequest = requestId + ":" + number;
            Standing mine = standing.stream().filter(one -> rowRequest.equals(one.requestId())).findFirst().orElse(null);
            if (mine != null && mine.same(plan)) {
                // The answer to the first sending was lost; it is told as it was then.
                entered++;
                total = total.add(plan.amount());
                told.add(row(number, "entered", plan, mine.number(), null));
                continue;
            }
            Standing same = standing.stream().filter(one -> one.same(plan)).findFirst().orElse(null);
            if (same != null) {
                told.add(row(number, "already", plan, same.number(), same.number() == null
                    ? "An earlier row is the same; give each its old document number if both are owed."
                    : same.number() + " is the same opening balance."));
                continue;
            }
            Standing holder = standing.stream().filter(one -> one.holds(plan)).findFirst().orElse(null);
            if (holder != null || used.contains(rowRequest)) {
                refused++;
                told.add(row(number, "refused", plan, null, holder != null
                    ? plan.partner().partnerName() + "'s document " + plan.reference() + " is there already with another amount or date."
                    : "This request id already did something else."));
                continue;
            }
            count++;
            String opening = String.format(Locale.ROOT, receivable ? "OPR-%04d" : "OPP-%04d", count);
            entered++;
            total = total.add(plan.amount());
            if (!request.dryRun()) {
                if (receivable) {
                    newSales.add(salesInvoice(project, company, plan, opening, rowRequest));
                } else {
                    newPurchases.add(purchaseInvoice(project, plan, opening, rowRequest));
                }
            }
            // No number is promised by a dry run: somebody else may enter one first.
            standing.add(new Standing(request.dryRun() ? null : opening, null, plan.partner().partnerId(), plan.amount(), plan.date(),
                plan.dueDate(), plan.reference(), true));
            told.add(row(number, "entered", plan, request.dryRun() ? null : opening, null));
        }
        salesInvoices.saveAllAndFlush(newSales);
        purchaseInvoices.saveAllAndFlush(newPurchases);
        return new OpeningBalancesResponse(request.dryRun(), entered, total, refused, told);
    }

    /** What the row says, or null when it has no amount or one of 0, as old programs list partners that owe nothing too. */
    private static Plan plan(OpeningBalancesRequest.Row row, boolean receivable, LocalDate asOf, Names names, Map<String, Integer> terms,
                             Optional<YearMonth> closed) {
        if (row == null) {
            throw bad("The row is empty.");
        }
        String typed = text(row.amount(), "amount", 40);
        if (typed == null) {
            return null;
        }
        if (typed.matches("^[-−△▲(].*")) {
            throw bad("An amount below 0 is money paid ahead; record it as a payment instead.");
        }
        BigDecimal amount = BankDepositImportService.amount(typed);
        if (amount == null) {
            throw bad("amount is whole won, not " + typed + ".");
        }
        if (amount.signum() == 0) {
            return null;
        }
        PartnerKey partner = names.find(row);
        if (receivable ? !partner.customer() : !partner.supplier()) {
            throw bad(partner.partnerName() + (receivable ? " is not a customer; turn that role on in Partners first."
                : " is not a supplier; turn that role on in Partners first."));
        }
        LocalDate date = date(row.date(), false);
        LocalDate due = date(row.dueDate(), true);
        if (date == null) {
            // One line for all a partner owes may already be past due on the last day of the old books.
            date = due != null && due.isBefore(asOf) ? due : asOf;
        }
        if (date.isAfter(asOf)) {
            throw bad("date " + date + " is after " + asOf + ", the last day of the old books.");
        }
        if (due == null) {
            due = date.plusDays(terms.getOrDefault(partner.partnerId(), 0));
        }
        if (due.isBefore(date)) {
            throw bad("dueDate " + due + " is before date " + date + ".");
        }
        if (ClosedMonths.holds(closed, date)) {
            throw conflict(ClosedMonths.refusal(closed.get()));
        }
        return new Plan(partner, amount.setScale(0), date, due, text(row.reference(), "reference", MAX_REFERENCE),
            text(row.note(), "note", MAX_NOTE));
    }

    private static LocalDate date(String typed, boolean due) {
        String value = text(typed, due ? "dueDate" : "date", 40);
        if (value == null) {
            return null;
        }
        LocalDate date = BankDepositImportService.date(value);
        if (date == null) {
            if (due) {
                throw bad("dueDate is like 2026-12-31, not " + value + ".");
            }
            throw bad("date is like 2026-12-31, not " + value + ".");
        }
        return date;
    }

    private SalesInvoice salesInvoice(String project, BillingProfile company, Plan plan, String number, String requestId) {
        SalesInvoice one = new SalesInvoice();
        one.setInvoiceId(ids.generate());
        one.setProjectId(project);
        one.setInvoiceNumber(number);
        one.setStatus(SalesInvoice.ISSUED);
        one.setTaxType(NO_TAX);
        one.setIssueDate(plan.date());
        one.setDueDate(plan.dueDate());
        one.setPartnerId(plan.partner().partnerId());
        one.setPartnerName(plan.partner().partnerName());
        one.setPartnerBusinessNumber(plan.partner().businessNumber());
        one.setCompanyName(company.getCompanyName());
        one.setCompanyBusinessNumber(company.getBusinessNumber());
        one.setCompanyRepresentative(company.getRepresentative());
        one.setCompanyAddress(company.getAddress());
        one.setSupplyAmount(plan.amount());
        one.setTaxAmount(BigDecimal.ZERO);
        one.setTotalAmount(plan.amount());
        one.setNote(plan.note());
        one.setRequestId(requestId);
        one.setCreatedBy(access.requireCurrentUserId());
        one.setCreatedAt(now());
        one.setOpening(true);
        one.setOpeningReference(plan.reference());
        return one;
    }

    private PurchaseInvoice purchaseInvoice(String project, Plan plan, String number, String requestId) {
        PurchaseInvoice one = new PurchaseInvoice();
        one.setInvoiceId(ids.generate());
        one.setProjectId(project);
        one.setInvoiceNumber(number);
        one.setStatus(PurchaseInvoice.RECORDED);
        one.setTaxType(NO_TAX);
        one.setIssueDate(plan.date());
        one.setDueDate(plan.dueDate());
        one.setPartnerId(plan.partner().partnerId());
        one.setPartnerName(plan.partner().partnerName());
        one.setPartnerBusinessNumber(plan.partner().businessNumber());
        one.setSupplierInvoiceNumber(plan.reference());
        one.setSupplyAmount(plan.amount());
        one.setTaxAmount(BigDecimal.ZERO);
        one.setTotalAmount(plan.amount());
        one.setNote(plan.note());
        one.setRequestId(requestId);
        one.setCreatedBy(access.requireCurrentUserId());
        one.setCreatedAt(now());
        one.setOpening(true);
        return one;
    }

    private List<Standing> standingReceivables(String project) {
        return salesInvoices.findAllByProjectId(project).stream()
            .filter(one -> one.isOpening() && SalesInvoice.ISSUED.equals(one.getStatus()))
            .map(one -> new Standing(one.getInvoiceNumber(), one.getRequestId(), one.getPartnerId(), one.getTotalAmount(),
                one.getIssueDate(), one.getDueDate(), one.getOpeningReference(), true)).toList();
    }

    /** One number is one of the supplier's documents, whichever kind (ADR-107 decision 3), so all that hold one are here. */
    private List<Standing> standingPayables(String project) {
        return Stream.concat(
            purchaseInvoices.findAllByProjectId(project).stream().filter(one -> PurchaseInvoice.RECORDED.equals(one.getStatus()))
                .map(one -> new Standing(one.getInvoiceNumber(), one.getRequestId(), one.getPartnerId(), one.getTotalAmount(),
                    one.getIssueDate(), one.getDueDate(), one.getSupplierInvoiceNumber(), one.isOpening())),
            purchaseCreditNotes.findAllByProjectId(project).stream().filter(one -> one.recorded())
                .map(one -> new Standing(one.getCreditNumber(), null, one.getPartnerId(), one.getTotalAmount(), one.getIssueDate(),
                    one.getIssueDate(), one.getSupplierCreditNumber(), false))).toList();
    }

    private static OpeningBalancesResponse.Row row(int number, String outcome, Plan plan, String opening, String message) {
        return new OpeningBalancesResponse.Row(number, outcome, plan.partner().partnerId(), plan.partner().partnerName(), plan.amount(),
            plan.date(), plan.dueDate(), plan.reference(), opening, message);
    }

    /** What the row calls its partner, to find it in the sheet by. */
    private static String shown(OpeningBalancesRequest.Row row) {
        return Stream.of(row.partnerName(), row.partnerCode(), row.businessNumber()).filter(one -> one != null && !one.isBlank())
            .findFirst().map(String::trim).orElse(null);
    }

    private static boolean receivable(String side) {
        if (!PartnerLedgerService.RECEIVABLE.equals(side) && !PartnerLedgerService.PAYABLE.equals(side)) {
            throw bad("side is receivable or payable.");
        }
        return PartnerLedgerService.RECEIVABLE.equals(side);
    }

    /** Finds a row's partner by code, else by business number, else by name. */
    private static final class Names {
        private final Map<String, PartnerKey> byCode;
        private final Map<String, PartnerKey> byName;
        private final Map<String, List<PartnerKey>> byNumber;

        private Names(List<PartnerKey> keys) {
            byCode = index(keys, PartnerKey::partnerCode);
            byName = index(keys, PartnerKey::partnerName);
            byNumber = keys.stream().filter(one -> one.businessNumber() != null).collect(Collectors.groupingBy(PartnerKey::businessNumber));
        }

        private PartnerKey find(OpeningBalancesRequest.Row row) {
            String code = text(row.partnerCode(), "partnerCode", 100);
            String number = text(row.businessNumber(), "businessNumber", 40);
            String name = text(row.partnerName(), "partnerName", 200);
            if (code == null && number == null && name == null) {
                throw bad("Give the partner's code, business number or name.");
            }
            PartnerKey named = name == null ? null : byName.get(key(name));
            PartnerKey found = code == null ? null : byCode.get(key(code));
            if (found == null && number != null) {
                List<PartnerKey> holders = byNumber.getOrDefault(number.replaceAll("\\D", ""), List.of());
                if (holders.size() > 1 && !holders.contains(named)) {
                    throw bad("More than one partner has business number " + number + "; give its code or its name.");
                }
                found = holders.isEmpty() ? null : holders.size() == 1 ? holders.get(0) : named;
            }
            if (found == null) {
                found = named;
            }
            if (found == null) {
                throw bad("No partner is called " + (name != null ? name : code != null ? code : number) + "; add it in Partners first.");
            }
            return found;
        }

        private static Map<String, PartnerKey> index(List<PartnerKey> keys, Function<PartnerKey, String> by) {
            Map<String, PartnerKey> found = new HashMap<>();
            for (PartnerKey one : keys) {
                if (by.apply(one) != null) {
                    found.put(key(by.apply(one)), one);
                }
            }
            return found;
        }

        private static String key(String value) {
            return value.trim().toLowerCase(Locale.ROOT);
        }
    }
}
