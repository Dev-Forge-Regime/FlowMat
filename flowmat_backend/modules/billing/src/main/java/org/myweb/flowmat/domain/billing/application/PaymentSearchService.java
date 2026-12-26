package org.myweb.flowmat.domain.billing.application;

import org.myweb.flowmat.domain.billing.domain.entity.SupplierRefund;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.function.BiFunction;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.CustomerPaymentPageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CustomerPaymentResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SupplierPaymentPageResponse;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerPayment;
import org.myweb.flowmat.domain.billing.domain.entity.CustomerRefund;
import org.myweb.flowmat.domain.billing.domain.entity.PaymentAllocation;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPayment;
import org.myweb.flowmat.domain.billing.domain.entity.SupplierPaymentAllocation;
import org.myweb.flowmat.domain.billing.repository.CustomerPaymentRepository;
import org.myweb.flowmat.domain.billing.repository.SupplierPaymentRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Customer and supplier payments a page at a time (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class PaymentSearchService {

    private static final Sort NEWEST_FIRST = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("paymentId"));

    private final CustomerPaymentRepository customerPayments;
    private final CustomerPaymentService customerService;
    private final SupplierPaymentRepository supplierPayments;
    private final SupplierPaymentService supplierService;
    private final ProjectAccess access;

    /**
     * @param open only payments with money neither on an invoice nor refunded
     * @param text in the payment number, the customer or the reference, ignoring case
     */
    public CustomerPaymentPageResponse searchCustomer(String projectId, String partnerId, String status, boolean open, String text, Integer limit,
                                                      String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        Specification<CustomerPayment> spec = matching(project, partnerId, status, text, KeysetCursor.decode(cursor));
        KeysetCursor.Page<CustomerPayment> page = KeysetCursor.page(
            customerPayments.findBy(open ? spec.and(openCustomer()) : spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getPaymentId()));
        return new CustomerPaymentPageResponse(customerService.responses(page.rows()), page.nextCursor());
    }

    /** Every customer payment with money left, as a refund chooses from. */
    public List<CustomerPaymentResponse> openCustomer(String projectId) {
        return customerService.responses(customerPayments.findAll(
            PaymentSearchService.<CustomerPayment>matching(readable(projectId), null, null, null, null).and(openCustomer()), NEWEST_FIRST));
    }

    /**
     * @param open only payments with money on no invoice
     * @param text in the payment number, the supplier or the reference, ignoring case
     */
    public SupplierPaymentPageResponse searchSupplier(String projectId, String partnerId, String status, boolean open, String text, Integer limit,
                                                      String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        Specification<SupplierPayment> spec = matching(project, partnerId, status, text, KeysetCursor.decode(cursor));
        KeysetCursor.Page<SupplierPayment> page = KeysetCursor.page(
            supplierPayments.findBy(open ? spec.and(openSupplier()) : spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getPaymentId()));
        return new SupplierPaymentPageResponse(supplierService.responses(page.rows()), page.nextCursor());
    }

    private static Specification<CustomerPayment> openCustomer() {
        return (root, query, cb) -> cb.and(cb.equal(root.get("status"), CustomerPayment.RECORDED),
            cb.greaterThan(root.<BigDecimal>get("amount"), cb.sum(
                spent(cb, query, root, PaymentAllocation.class, (builder, one) -> builder.isNull(one.get("releasedAt"))),
                spent(cb, query, root, CustomerRefund.class, (builder, one) -> builder.equal(one.get("status"), CustomerRefund.ISSUED)))));
    }

    private static Specification<SupplierPayment> openSupplier() {
        return (root, query, cb) -> cb.and(cb.equal(root.get("status"), SupplierPayment.RECORDED),
            cb.greaterThan(root.<BigDecimal>get("amount"),
                cb.sum(spent(cb, query, root, SupplierPaymentAllocation.class, (builder, one) -> builder.isNull(one.get("releasedAt"))),
                    spent(cb, query, root, SupplierRefund.class, (builder, one) -> builder.equal(one.get("status"), SupplierRefund.RECORDED)))));
    }

    /** What the rows of a kind that still count took of the payment. */
    private static <T> Expression<BigDecimal> spent(CriteriaBuilder cb, CriteriaQuery<?> query, Root<?> payment, Class<T> kind,
                                                    BiFunction<CriteriaBuilder, Root<T>, Predicate> counts) {
        Subquery<BigDecimal> sum = query.subquery(BigDecimal.class);
        Root<T> one = sum.from(kind);
        return sum.select(cb.coalesce(cb.sum(one.<BigDecimal>get("amount")), BigDecimal.ZERO))
            .where(cb.equal(one.get("paymentId"), payment.get("paymentId")), counts.apply(cb, one));
    }

    private static <T> Specification<T> matching(String project, String partnerId, String typedStatus, String text, KeysetCursor after) {
        String partner = trimToNull(partnerId);
        StorableText.require(partner, "partnerId");
        String status = status(typedStatus);
        String needle = trimToNull(text);
        return (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            if (partner != null) {
                where.add(cb.equal(root.get("partnerId"), partner));
            }
            if (status != null) {
                where.add(cb.equal(root.get("status"), status));
            }
            if (needle != null) {
                where.add(ListPredicates.contains(cb, root, needle, "paymentNumber", "partnerName", "reference"));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "paymentId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
    }

    /** Both kinds of payment use the same two. */
    private static String status(String typed) {
        String status = trimToNull(typed);
        if (status != null && !status.equals(CustomerPayment.RECORDED) && !status.equals(CustomerPayment.CANCELLED)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "status is recorded or cancelled.");
        }
        return status;
    }

    private String readable(String projectId) {
        String project = trimToNull(projectId);
        if (project == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        access.requireProjectReadAccess(project);
        return project;
    }

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
