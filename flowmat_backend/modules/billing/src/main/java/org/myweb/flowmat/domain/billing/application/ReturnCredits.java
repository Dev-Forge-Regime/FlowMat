package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.CreditUseRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.CreditOptionResponse;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentCredit;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentCreditRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.purchasing.application.publicapi.CreditView;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseCreditGuard;
import org.myweb.flowmat.domain.purchasing.application.publicapi.PurchaseCreditQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * The supplier's return credits (PO47) that offset payments use (docs/architecture/adr/ADR-068-return-credit-offset.md). A credit
 * gives at most what stands of it in whole won, less what live offsets used; purchasing asks before a credit changes, so it never
 * falls below what was used. Reads and writes under the project's billing lock.
 */
@Component
@RequiredArgsConstructor
public class ReturnCredits implements PurchaseCreditGuard {
    private static final int MAX_CREDITS = 200;

    private final PurchaseCreditQuery credits;
    private final SupplierPaymentCreditRepository uses;
    private final SalesInvoiceRepository locks;
    private final PartnerQuery partners;
    private final ProjectAccess access;

    /** The supplier's credits with what is left of each, oldest first; one withdrawn or used up is listed with nothing left. */
    @Transactional(readOnly = true)
    public List<CreditOptionResponse> options(String projectId, String partnerId) {
        if (projectId == null || projectId.isBlank() || partnerId == null || partnerId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId and partnerId are required.");
        }
        access.requireProjectReadAccess(projectId.trim());
        PartnerView supplier = partners.find(projectId.trim(), partnerId.trim()).filter(PartnerView::supplier)
            .orElseThrow(() -> new BusinessException(ErrorCode.BAD_REQUEST, "Choose a supplier of this project."));
        List<CreditView> theirs = credits.creditsFrom(projectId.trim(), supplier.partnerName());
        Map<String, BigDecimal> used = used(theirs.stream().map(CreditView::returnId).toList());
        return theirs.stream().map(one -> {
            BigDecimal standing = whole(one.amount());
            BigDecimal spent = used.getOrDefault(one.returnId(), BigDecimal.ZERO);
            return new CreditOptionResponse(one.returnId(), one.purchaseOrderId(), one.orderNumber(), one.itemId(), one.lotNo(),
                one.returnedQuantity(), one.creditNote(), one.creditedAt(), standing, spent, standing.subtract(spent).max(BigDecimal.ZERO));
        }).toList();
    }

    /**
     * Records the credits an offset payment uses (ADR-068 decision 2): each a credit of the payment's supplier, at most what is left
     * of it, all adding up to the payment's amount. Refuses credits on a payment that is not an offset.
     */
    void use(SupplierPayment payment, List<CreditUseRequest> wanted) {
        List<CreditUseRequest> typed = wanted == null ? List.of() : wanted;
        if (typed.isEmpty()) {
            return;
        }
        if (!"offset".equals(payment.getMethod())) {
            throw bad("Only an offset uses return credits.");
        }
        if (typed.size() > MAX_CREDITS) {
            throw bad("An offset uses at most " + MAX_CREDITS + " credits.");
        }
        Set<String> seen = new HashSet<>();
        for (CreditUseRequest one : typed) {
            if (one == null || one.returnId() == null || one.returnId().isBlank()) {
                throw bad("Each credit names its returnId.");
            }
            if (!seen.add(one.returnId().trim())) {
                throw bad("A credit is named twice.");
            }
        }
        Map<String, CreditView> found = credits.find(payment.getProjectId(), seen).stream()
            .collect(Collectors.toMap(CreditView::returnId, Function.identity()));
        Map<String, BigDecimal> used = used(seen);
        BigDecimal total = BigDecimal.ZERO;
        OffsetDateTime at = OffsetDateTime.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
        for (CreditUseRequest one : typed) {
            CreditView credit = found.get(one.returnId().trim());
            if (credit == null || credit.supplierName() == null
                || !credit.supplierName().trim().equalsIgnoreCase(payment.getPartnerName().trim())) {
                throw bad("Choose a return credit of " + payment.getPartnerName() + ".");
            }
            BigDecimal left = whole(credit.amount()).subtract(used.getOrDefault(credit.returnId(), BigDecimal.ZERO));
            BigDecimal amount = one.amount() == null ? left : Allocations.won(one.amount());
            if (amount == null || amount.signum() <= 0) {
                throw bad("The credit on " + credit.orderNumber() + " is used in whole won, more than 0.");
            }
            if (amount.compareTo(left) > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, "Only " + left.max(BigDecimal.ZERO).toPlainString()
                    + " is left of the credit on " + credit.orderNumber() + ".");
            }
            total = total.add(amount);
            SupplierPaymentCredit row = new SupplierPaymentCredit();
            row.setPaymentId(payment.getPaymentId());
            row.setReturnId(credit.returnId());
            row.setProjectId(payment.getProjectId());
            row.setAmount(amount);
            row.setCreatedAt(at);
            uses.save(row);
        }
        if (total.compareTo(payment.getAmount()) != 0) {
            throw bad("The credits add up to " + total.toPlainString() + "; the offset is " + payment.getAmount().toPlainString() + ".");
        }
        uses.flush();
    }

    /** Releases what a cancelled payment used, so the credit can be used again. */
    void release(String paymentId, OffsetDateTime at) {
        List<SupplierPaymentCredit> live = uses.findAllByPaymentIdIn(List.of(paymentId)).stream().filter(SupplierPaymentCredit::live).toList();
        live.forEach(one -> one.setReleasedAt(at));
        uses.saveAllAndFlush(live);
    }

    /** Refuses (409) changing a credit to less than live offsets used of it (ADR-068 decision 4). */
    @Override
    public void checkChange(String projectId, String returnId, BigDecimal amount) {
        locks.lockKey(BillingLock.of(projectId));
        BigDecimal spent = used(List.of(returnId)).getOrDefault(returnId, BigDecimal.ZERO);
        if (spent.signum() > 0 && (amount == null || whole(amount).compareTo(spent) < 0)) {
            throw new BusinessException(ErrorCode.CONFLICT, spent.toPlainString() + " of this credit is used by offset payments; "
                + "cancel them before " + (amount == null ? "withdrawing it." : "lowering it below that."));
        }
    }

    private Map<String, BigDecimal> used(java.util.Collection<String> returnIds) {
        if (returnIds.isEmpty()) {
            return Map.of();
        }
        return uses.findAllByReturnIdInAndReleasedAtIsNull(returnIds).stream().collect(Collectors.groupingBy(SupplierPaymentCredit::getReturnId,
            Collectors.reducing(BigDecimal.ZERO, SupplierPaymentCredit::getAmount, BigDecimal::add)));
    }

    /** The credit in whole won, down; 0 for one withdrawn. */
    private static BigDecimal whole(BigDecimal amount) {
        return amount == null ? BigDecimal.ZERO : amount.setScale(0, RoundingMode.DOWN);
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
