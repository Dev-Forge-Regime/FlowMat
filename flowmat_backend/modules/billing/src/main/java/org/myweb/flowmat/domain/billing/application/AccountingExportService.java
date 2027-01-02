package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.AccountingProfileRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.AccountingProfileResponse;
import org.myweb.flowmat.domain.billing.domain.entity.AccountingProfile;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.repository.AccountingProfileRepository;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.BusinessNumber;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerBilling;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.SalesWriteOffRepository;
import org.myweb.flowmat.domain.billing.domain.entity.SalesCreditNote;
import org.myweb.flowmat.domain.billing.domain.entity.SalesWriteOff;

/**
 * Journal lines for an accounting program (docs/architecture/adr/ADR-061-accounting-export.md): sales and purchase invoices,
 * customer payments and payments to suppliers of a period, each as balanced debit and credit lines on the project's account codes.
 * A cancelled document is reversed on the day it was cancelled, unless it was issued and cancelled in the same period. FlowMat keeps
 * no general ledger (ADR-050 D8); this only exports.
 */
@Service
@RequiredArgsConstructor
public class AccountingExportService {
    /** The default codes, common in Korean charts of accounts; a company changes them to its own (decision 2). */
    static final AccountingProfile DEFAULTS = defaults();
    private static final String HEADER = "date,voucher_number,kind,line_no,account_code,account_name,debit,credit,partner_name,"
        + "partner_business_number,memo\n";

    private final AccountingProfileRepository profiles;
    private final SalesInvoiceRepository salesInvoices;
    private final SalesCreditNoteRepository creditNotes;
    private final SalesWriteOffRepository writeOffs;
    private final org.myweb.flowmat.domain.billing.repository.CustomerRefundRepository refunds;
    private final PurchaseInvoiceRepository purchaseInvoices;
    private final CustomerPaymentRepository customerPayments;
    private final SupplierPaymentRepository supplierPayments;
    private final org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository purchaseCreditNotes;
    private final org.myweb.flowmat.domain.billing.repository.SupplierRefundRepository supplierRefunds;
    private final PartnerQuery partners;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;

    @Transactional(readOnly = true)
    public AccountingProfileResponse profile(String projectId) {
        access.requireProjectReadAccess(projectId);
        return response(projectId, profiles.findById(projectId).orElse(null));
    }

    /** Saves the codes whole from the version the form loaded (decision 2); of two saves from one version the second is refused. */
    @Transactional
    public AccountingProfileResponse save(String projectId, AccountingProfileRequest request) {
        access.requireProjectWriteAccess(projectId);
        if (request == null || request.expectedVersion() == null) {
            throw bad("Send the account codes and expectedVersion.");
        }
        profiles.lockKey("accounting-profile|" + projectId);
        AccountingProfile profile = profiles.findById(projectId).orElse(null);
        long current = profile == null ? 0 : profile.getVersion();
        if (current != request.expectedVersion()) {
            throw new BusinessException(ErrorCode.CONFLICT, "The account codes changed since they were opened; reload them and try again.");
        }
        if (profile == null) {
            profile = new AccountingProfile();
            profile.setProjectId(projectId);
        }
        profile.setReceivableAccount(code(request.receivableAccount(), "receivableAccount"));
        profile.setRevenueAccount(code(request.revenueAccount(), "revenueAccount"));
        profile.setOutputVatAccount(code(request.outputVatAccount(), "outputVatAccount"));
        profile.setPurchaseAccount(code(request.purchaseAccount(), "purchaseAccount"));
        profile.setInputVatAccount(code(request.inputVatAccount(), "inputVatAccount"));
        profile.setPayableAccount(code(request.payableAccount(), "payableAccount"));
        profile.setBankAccount(code(request.bankAccount(), "bankAccount"));
        profile.setCashAccount(code(request.cashAccount(), "cashAccount"));
        profile.setNotesReceivableAccount(code(request.notesReceivableAccount(), "notesReceivableAccount"));
        profile.setNotesPayableAccount(code(request.notesPayableAccount(), "notesPayableAccount"));
        // 대손상각비를 보내지 않는 화면은 저장된 것을 그대로 둔다(ADR-075).
        profile.setBadDebtAccount(request.badDebtAccount() == null
            ? (profile.getBadDebtAccount() == null ? DEFAULTS.getBadDebtAccount() : profile.getBadDebtAccount())
            : code(request.badDebtAccount(), "badDebtAccount"));
        profile.setVersion(current + 1);
        profile.setUpdatedBy(access.requireCurrentUserId());
        profile.setUpdatedAt(OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS));
        return response(projectId, profiles.saveAndFlush(profile));
    }

    /** The journal lines of a period as CSV (decisions 1, 3 and 4). */
    @Transactional(readOnly = true)
    public String export(String projectId, LocalDate from, LocalDate to) {
        if (projectId == null || projectId.isBlank()) {
            throw bad("projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectReadAccess(project);
        if (from == null || to == null || to.isBefore(from)) {
            throw bad("Give from and to dates, to on or after from.");
        }
        AccountingProfile codes = profiles.findById(project).orElse(DEFAULTS);
        Period period = new Period(from, to);
        List<Voucher> vouchers = new ArrayList<>();
        Map<String, Optional<PartnerBilling>> partnerOf = new HashMap<>();

        for (SalesInvoice one : salesInvoices.findAllByProjectId(project)) {
            if (one.isOpening()) {
                // The books have it from before the company moved in (ADR-126); only the money put on it is new to them.
                continue;
            }
            Voucher voucher = new Voucher(one.getIssueDate(), one.getInvoiceNumber(), "sales", 0, one.getPartnerName(),
                BusinessNumber.formatted(one.getPartnerBusinessNumber()), "매출 " + one.getInvoiceNumber());
            voucher.debit(codes.getReceivableAccount(), "외상매출금", one.getTotalAmount());
            voucher.credit(codes.getRevenueAccount(), "매출", one.getSupplyAmount());
            voucher.credit(codes.getOutputVatAccount(), "부가세예수금", one.getTaxAmount());
            period.add(vouchers, voucher, cancelledOn(project, SalesInvoice.CANCELLED.equals(one.getStatus()), one.getCancelledAt()));
        }
        // A credit note takes returned goods off an invoice (ADR-070 decision 5): the sale and its tax go back, and so does what is owed.
        Map<String, SalesInvoice> invoiceOf = new HashMap<>();
        salesInvoices.findAllByProjectId(project).forEach(one -> invoiceOf.put(one.getInvoiceId(), one));
        for (SalesCreditNote one : creditNotes.findAllByProjectId(project)) {
            SalesInvoice invoice = invoiceOf.get(one.getInvoiceId());
            Voucher voucher = new Voucher(one.getIssueDate(), one.getCreditNumber(), "sales_credit", 0, one.getPartnerName(),
                invoice == null ? null : BusinessNumber.formatted(invoice.getPartnerBusinessNumber()),
                "매출 환입 " + one.getCreditNumber() + (invoice == null ? "" : " (" + invoice.getInvoiceNumber() + ")"));
            voucher.debit(codes.getRevenueAccount(), "매출", one.getSupplyAmount());
            voucher.debit(codes.getOutputVatAccount(), "부가세예수금", one.getTaxAmount());
            voucher.credit(codes.getReceivableAccount(), "외상매출금", one.getTotalAmount());
            period.add(vouchers, voucher, cancelledOn(project, !one.issued(), one.getCancelledAt()));
        }
        // 대손은 받지 못할 돈을 비용으로 돌린다(ADR-075).
        for (SalesWriteOff one : writeOffs.findAllByProjectId(project)) {
            SalesInvoice invoice = invoiceOf.get(one.getInvoiceId());
            Voucher voucher = new Voucher(one.getWrittenOffOn(), one.getWriteOffNumber(), "bad_debt", 0, one.getPartnerName(),
                invoice == null ? null : BusinessNumber.formatted(invoice.getPartnerBusinessNumber()),
                "대손 " + one.getWriteOffNumber() + (invoice == null ? "" : " (" + invoice.getInvoiceNumber() + ")"));
            voucher.debit(codes.getBadDebtAccount(), "대손상각비", one.getAmount());
            voucher.credit(codes.getReceivableAccount(), "외상매출금", one.getAmount());
            period.add(vouchers, voucher, cancelledOn(project, !one.issued(), one.getCancelledAt()));
        }
        for (CustomerPayment one : customerPayments.findAllByProjectId(project)) {
            Voucher voucher = new Voucher(one.getReceivedOn(), one.getPaymentNumber(), "receipt", 1, one.getPartnerName(),
                businessNumber(project, one.getPartnerId(), partnerOf), "입금 " + one.getPaymentNumber() + reference(one.getReference()));
            switch (one.getMethod()) {
                case "cash" -> voucher.debit(codes.getCashAccount(), "현금", one.getAmount());
                case "bill" -> voucher.debit(codes.getNotesReceivableAccount(), "받을어음", one.getAmount());
                default -> voucher.debit(codes.getBankAccount(), "보통예금", one.getAmount());
            }
            voucher.credit(codes.getReceivableAccount(), "외상매출금", one.getAmount());
            period.add(vouchers, voucher, cancelledOn(project, CustomerPayment.CANCELLED.equals(one.getStatus()), one.getCancelledAt()));
        }
        // 환불은 받은 돈을 돌려주어 외상매출금을 되살린다(ADR-076).
        for (org.myweb.flowmat.domain.billing.domain.entity.CustomerRefund one : refunds.findAllByProjectId(project)) {
            Voucher voucher = new Voucher(one.getRefundedOn(), one.getRefundNumber(), "refund", 1, one.getPartnerName(),
                businessNumber(project, one.getPartnerId(), partnerOf), "환불 " + one.getRefundNumber());
            voucher.debit(codes.getReceivableAccount(), "외상매출금", one.getAmount());
            if ("cash".equals(one.getMethod())) {
                voucher.credit(codes.getCashAccount(), "현금", one.getAmount());
            } else {
                voucher.credit(codes.getBankAccount(), "보통예금", one.getAmount());
            }
            period.add(vouchers, voucher, cancelledOn(project, !one.issued(), one.getCancelledAt()));
        }
        for (PurchaseInvoice one : purchaseInvoices.findAllByProjectId(project)) {
            if (one.isOpening()) {
                continue;
            }
            Voucher voucher = new Voucher(one.getIssueDate(), one.getInvoiceNumber(), "purchase", 2, one.getPartnerName(),
                BusinessNumber.formatted(one.getPartnerBusinessNumber()), "매입 " + one.getInvoiceNumber()
                + (one.getSupplierInvoiceNumber() == null ? "" : " (" + one.getSupplierInvoiceNumber() + ")"));
            voucher.debit(codes.getPurchaseAccount(), "매입", one.getSupplyAmount());
            voucher.debit(codes.getInputVatAccount(), "부가세대급금", one.getTaxAmount());
            voucher.credit(codes.getPayableAccount(), "외상매입금", one.getTotalAmount());
            period.add(vouchers, voucher, cancelledOn(project, PurchaseInvoice.CANCELLED.equals(one.getStatus()), one.getCancelledAt()));
        }
        // A supplier's credit note takes a purchase and its input tax back, and so what is owed (ADR-107).
        Map<String, PurchaseInvoice> boughtOf = new HashMap<>();
        purchaseInvoices.findAllByProjectId(project).forEach(one -> boughtOf.put(one.getInvoiceId(), one));
        for (org.myweb.flowmat.domain.billing.domain.entity.PurchaseCreditNote one : purchaseCreditNotes.findAllByProjectId(project)) {
            PurchaseInvoice invoice = boughtOf.get(one.getInvoiceId());
            Voucher voucher = new Voucher(one.getIssueDate(), one.getCreditNumber(), "purchase_credit", 2, one.getPartnerName(),
                invoice == null ? null : BusinessNumber.formatted(invoice.getPartnerBusinessNumber()),
                "매입 환출 " + one.getCreditNumber() + (invoice == null ? "" : " (" + invoice.getInvoiceNumber() + ")"));
            voucher.debit(codes.getPayableAccount(), "외상매입금", one.getTotalAmount());
            voucher.credit(codes.getPurchaseAccount(), "매입", one.getSupplyAmount());
            voucher.credit(codes.getInputVatAccount(), "부가세대급금", one.getTaxAmount());
            period.add(vouchers, voucher, cancelledOn(project, !one.recorded(), one.getCancelledAt()));
        }
        for (org.myweb.flowmat.domain.billing.domain.entity.SupplierRefund one : supplierRefunds.findAllByProjectId(project)) {
            Voucher voucher = new Voucher(one.getRefundedOn(), one.getRefundNumber(), "supplier_refund", 3, one.getPartnerName(),
                businessNumber(project, one.getPartnerId(), partnerOf), "지급 되돌림 " + one.getRefundNumber());
            if ("cash".equals(one.getMethod())) {
                voucher.debit(codes.getCashAccount(), "현금", one.getAmount());
            } else {
                voucher.debit(codes.getBankAccount(), "보통예금", one.getAmount());
            }
            voucher.credit(codes.getPayableAccount(), "외상매입금", one.getAmount());
            period.add(vouchers, voucher, cancelledOn(project, !one.recorded(), one.getCancelledAt()));
        }
        for (SupplierPayment one : supplierPayments.findAllByProjectId(project)) {
            Voucher voucher = new Voucher(one.getPaidOn(), one.getPaymentNumber(), "payment", 3, one.getPartnerName(),
                businessNumber(project, one.getPartnerId(), partnerOf), "지급 " + one.getPaymentNumber() + reference(one.getReference()));
            voucher.debit(codes.getPayableAccount(), "외상매입금", one.getAmount());
            switch (one.getMethod()) {
                case "cash" -> voucher.credit(codes.getCashAccount(), "현금", one.getAmount());
                case "bill" -> voucher.credit(codes.getNotesPayableAccount(), "지급어음", one.getAmount());
                case "offset" -> voucher.credit(codes.getPurchaseAccount(), "매입", one.getAmount());
                default -> voucher.credit(codes.getBankAccount(), "보통예금", one.getAmount());
            }
            period.add(vouchers, voucher, cancelledOn(project, SupplierPayment.CANCELLED.equals(one.getStatus()), one.getCancelledAt()));
        }

        vouchers.sort(Comparator.comparing(Voucher::date).thenComparingInt(Voucher::order).thenComparing(Voucher::number, DocumentNumbers.ORDER)
            .thenComparing(Voucher::reversal));
        StringBuilder csv = new StringBuilder(HEADER);
        for (Voucher voucher : vouchers) {
            int lineNo = 0;
            for (Line line : voucher.lines()) {
                csv.append(String.join(",", List.of(voucher.date().toString(), SalesInvoiceService.cell(voucher.number()), voucher.kind(),
                    String.valueOf(++lineNo), SalesInvoiceService.cell(line.code()), SalesInvoiceService.cell(line.name()),
                    line.debit().toPlainString(), line.credit().toPlainString(), SalesInvoiceService.cell(voucher.partnerName()),
                    SalesInvoiceService.cell(voucher.partnerBusinessNumber()), SalesInvoiceService.cell(voucher.memo())))).append('\n');
            }
        }
        return csv.toString();
    }

    private LocalDate cancelledOn(String project, boolean cancelled, OffsetDateTime cancelledAt) {
        return cancelled && cancelledAt != null ? calendar.date(project, cancelledAt.toInstant()) : null;
    }

    private String businessNumber(String project, String partnerId, Map<String, Optional<PartnerBilling>> cache) {
        return cache.computeIfAbsent(partnerId, id -> partners.billingDetails(project, id)).map(PartnerBilling::businessNumber).orElse(null);
    }

    private static String reference(String reference) {
        return reference == null ? "" : " " + reference;
    }

    /** Which entries of a document fall in the period (decision 4). */
    private record Period(LocalDate from, LocalDate to) {
        boolean holds(LocalDate date) {
            return !date.isBefore(from) && !date.isAfter(to);
        }

        void add(List<Voucher> into, Voucher voucher, LocalDate cancelledOn) {
            boolean cancelledByEnd = cancelledOn != null && !cancelledOn.isAfter(to);
            if (holds(voucher.date()) && !cancelledByEnd) {
                into.add(voucher);
            }
            if (cancelledOn != null && holds(cancelledOn) && voucher.date().isBefore(from)) {
                into.add(voucher.reversedOn(cancelledOn));
            }
        }
    }

    private record Line(String code, String name, BigDecimal debit, BigDecimal credit) {
    }

    /** One document's balanced lines. */
    private record Voucher(LocalDate date, String number, String kind, int order, String partnerName, String partnerBusinessNumber,
                           String memo, boolean reversal, List<Line> lines) {
        Voucher(LocalDate date, String number, String kind, int order, String partnerName, String partnerBusinessNumber, String memo) {
            this(date, number, kind, order, partnerName, partnerBusinessNumber, memo, false, new ArrayList<>());
        }

        void debit(String code, String name, BigDecimal amount) {
            if (amount != null && amount.signum() != 0) {
                lines.add(new Line(code, name, amount, BigDecimal.ZERO));
            }
        }

        void credit(String code, String name, BigDecimal amount) {
            if (amount != null && amount.signum() != 0) {
                lines.add(new Line(code, name, BigDecimal.ZERO, amount));
            }
        }

        /** The same lines with debit and credit swapped, debits first as in any entry, on the day the document was cancelled. */
        Voucher reversedOn(LocalDate day) {
            List<Line> swapped = lines.stream().map(line -> new Line(line.code(), line.name(), line.credit(), line.debit())).toList();
            List<Line> ordered = new ArrayList<>(swapped.stream().filter(line -> line.debit().signum() > 0).toList());
            ordered.addAll(swapped.stream().filter(line -> line.debit().signum() == 0).toList());
            return new Voucher(day, number, kind, order, partnerName, partnerBusinessNumber, "취소 " + memo, true, ordered);
        }
    }

    private static AccountingProfileResponse response(String projectId, AccountingProfile saved) {
        AccountingProfile one = saved == null ? DEFAULTS : saved;
        return new AccountingProfileResponse(projectId, one.getReceivableAccount(), one.getRevenueAccount(), one.getOutputVatAccount(),
            one.getPurchaseAccount(), one.getInputVatAccount(), one.getPayableAccount(), one.getBankAccount(), one.getCashAccount(),
            one.getNotesReceivableAccount(), one.getNotesPayableAccount(), saved == null ? 0 : saved.getVersion(),
            saved == null ? null : saved.getUpdatedBy(), saved == null ? null : saved.getUpdatedAt(), one.getBadDebtAccount());
    }

    private static AccountingProfile defaults() {
        AccountingProfile profile = new AccountingProfile();
        profile.setReceivableAccount("108");
        profile.setRevenueAccount("401");
        profile.setOutputVatAccount("255");
        profile.setPurchaseAccount("153");
        profile.setInputVatAccount("135");
        profile.setPayableAccount("251");
        profile.setBankAccount("103");
        profile.setCashAccount("101");
        profile.setNotesReceivableAccount("110");
        profile.setNotesPayableAccount("252");
        profile.setBadDebtAccount("835");
        return profile;
    }

    private static String code(String value, String field) {
        String trimmed = value == null ? "" : value.trim();
        if (!trimmed.matches("[0-9A-Za-z._-]{1,20}")) {
            throw bad(field + " is an account code of 1 to 20 letters, digits, dots, dashes or underscores.");
        }
        return trimmed;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
