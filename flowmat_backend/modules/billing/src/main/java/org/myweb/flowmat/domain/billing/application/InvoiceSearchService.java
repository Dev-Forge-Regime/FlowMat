package org.myweb.flowmat.domain.billing.application;

import jakarta.persistence.criteria.Predicate;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Stream;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.InvoicePartnerResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.InvoiceSupplyTotalsResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseInvoicePageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseInvoiceResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SalesInvoicePageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SalesInvoiceResponse;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.PurchaseInvoiceLine;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoiceLine;
import org.myweb.flowmat.domain.billing.repository.DaySupply;
import org.myweb.flowmat.domain.billing.repository.PurchaseCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.SalesCreditNoteRepository;
import org.myweb.flowmat.domain.billing.repository.PartnerName;
import org.myweb.flowmat.domain.billing.repository.PurchaseInvoiceRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Sales and supplier invoices a page at a time, and sums over all of them (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class InvoiceSearchService {

    private static final Sort NEWEST_FIRST = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("invoiceId"));
    private static final int MAX_YEARS = 10;
    private static final int MAX_YEAR = 9999;

    private final SalesInvoiceRepository sales;
    private final SalesInvoiceService salesService;
    private final PurchaseInvoiceRepository purchases;
    private final PurchaseInvoiceService purchasesService;
    private final SalesCreditNoteRepository salesCredits;
    private final PurchaseCreditNoteRepository purchaseCredits;
    private final ProjectAccess access;

    /** @param text in the invoice number, the customer or a line's shipment, item code or item name, ignoring case */
    public SalesInvoicePageResponse searchSales(String projectId, String partnerId, String status, String text, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        Specification<SalesInvoice> spec = matching(project, partnerId, status(status, SalesInvoice.ISSUED, SalesInvoice.CANCELLED), KeysetCursor.decode(cursor),
            text, SalesInvoiceLine.class, new String[] {"invoiceNumber", "partnerName"}, new String[] {"shipmentNumber", "itemCode", "itemName"});
        KeysetCursor.Page<SalesInvoice> page = KeysetCursor.page(sales.findBy(spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getInvoiceId()));
        return new SalesInvoicePageResponse(salesService.responses(page.rows()), page.nextCursor());
    }

    /** @param text in either invoice number, the supplier or a line's order, item code or item name, ignoring case */
    public PurchaseInvoicePageResponse searchPurchase(String projectId, String partnerId, String status, String text, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        Specification<PurchaseInvoice> spec = matching(project, partnerId, status(status, PurchaseInvoice.RECORDED, PurchaseInvoice.CANCELLED), KeysetCursor.decode(cursor),
            text, PurchaseInvoiceLine.class, new String[] {"invoiceNumber", "supplierInvoiceNumber", "partnerName"}, new String[] {"orderNumber", "itemCode", "itemName"});
        KeysetCursor.Page<PurchaseInvoice> page = KeysetCursor.page(purchases.findBy(spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getInvoiceId()));
        return new PurchaseInvoicePageResponse(purchasesService.responses(page.rows()), page.nextCursor());
    }

    /** The sales invoices with something left to pay: every one of them, as sums and allocations need. */
    public List<SalesInvoiceResponse> openSales(String projectId, String partnerId) {
        return salesService.responses(sales.findOpen(readable(projectId), trimToNull(partnerId)));
    }

    public List<PurchaseInvoiceResponse> openPurchase(String projectId, String partnerId) {
        return purchasesService.responses(purchases.findOpen(readable(projectId), trimToNull(partnerId)));
    }

    /** Both days included. A credit note comes off in the month it is dated, not its invoice's. */
    public InvoiceSupplyTotalsResponse salesTotals(String projectId, LocalDate from, LocalDate to, String partnerId) {
        String project = readable(projectId);
        checkPeriod(from, to);
        return totals(sales.sumSupplyByDay(project, from, to, trimToNull(partnerId)),
            salesCredits.sumCreditedByDay(project, from, to, trimToNull(partnerId)));
    }

    public InvoiceSupplyTotalsResponse purchaseTotals(String projectId, LocalDate from, LocalDate to, String partnerId) {
        String project = readable(projectId);
        checkPeriod(from, to);
        return totals(purchases.sumSupplyByDay(project, from, to, trimToNull(partnerId)),
            purchaseCredits.sumCreditedByDay(project, from, to, trimToNull(partnerId)));
    }

    public List<InvoicePartnerResponse> salesPartners(String projectId) {
        return partners(sales.findPartnerNames(readable(projectId)));
    }

    public List<InvoicePartnerResponse> purchasePartners(String projectId) {
        return partners(purchases.findPartnerNames(readable(projectId)));
    }

    private static <T> Specification<T> matching(String project, String partnerId, String status, KeysetCursor after, String text, Class<?> line,
                                                 String[] fields, String[] lineFields) {
        String partner = trimToNull(partnerId);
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
                where.add(cb.or(ListPredicates.contains(cb, root, needle, fields),
                    ListPredicates.lineContains(cb, query, root, line, "invoiceId", needle, lineFields)));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "invoiceId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
    }

    private static InvoiceSupplyTotalsResponse totals(List<DaySupply> invoiced, List<DaySupply> credited) {
        Map<String, BigDecimal> months = new TreeMap<>();
        Stream.concat(invoiced.stream(), credited.stream()).forEach(day -> months.merge(YearMonth.from(day.getDay()).toString(), day.getSupplyAmount(), BigDecimal::add));
        return new InvoiceSupplyTotalsResponse(months.values().stream().reduce(BigDecimal.ZERO, BigDecimal::add),
            months.entrySet().stream().map(one -> new InvoiceSupplyTotalsResponse.Month(one.getKey(), one.getValue())).toList());
    }

    private static List<InvoicePartnerResponse> partners(List<PartnerName> newestFirst) {
        Map<String, String> names = new LinkedHashMap<>();
        newestFirst.forEach(one -> names.putIfAbsent(one.getPartnerId(), one.getPartnerName()));
        return names.entrySet().stream().map(one -> new InvoicePartnerResponse(one.getKey(), one.getValue())).toList();
    }

    private static void checkPeriod(LocalDate from, LocalDate to) {
        // The years are looked at first: a day far enough out cannot be added to, nor kept by the database.
        if (from == null || to == null || from.getYear() < 1 || to.getYear() > MAX_YEAR || from.isAfter(to)
            || from.plusYears(MAX_YEARS).isBefore(to)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Give a period of at most " + MAX_YEARS + " years, from its first day to its last.");
        }
    }

    private static String status(String typed, String live, String cancelled) {
        String status = trimToNull(typed);
        if (status != null && !status.equals(live) && !status.equals(cancelled)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "status is " + live + " or " + cancelled + ".");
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
