package org.myweb.flowmat.domain.billing.api;

import java.time.LocalDate;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.InvoicePartnerResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.InvoiceSupplyTotalsResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseInvoicePageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseInvoiceResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SalesInvoicePageResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SalesInvoiceResponse;
import org.myweb.flowmat.domain.billing.application.InvoiceSearchService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Reads over a project's invoices that do not send them all (docs/architecture/adr/ADR-103-list-paging.md). */
@RestController
@RequiredArgsConstructor
public class InvoiceSearchController {

    private final InvoiceSearchService service;

    /** A page of the invoices that match, newest first. */
    @GetMapping("/sales-invoices/search")
    public ApiResponse<SalesInvoicePageResponse> searchSales(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "partnerId", required = false) String partnerId,
        @RequestParam(value = "status", required = false) String status,
        @RequestParam(value = "q", required = false) String text,
        @RequestParam(value = "limit", required = false) Integer limit,
        @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(service.searchSales(projectId, partnerId, status, text, limit, cursor));
    }

    /** Every invoice with something left to pay; one customer's when asked. */
    @GetMapping("/sales-invoices/open")
    public ApiResponse<List<SalesInvoiceResponse>> openSales(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(service.openSales(projectId, partnerId));
    }

    /** Supply amounts of a period, in all and by month; cancelled invoices are left out. */
    @GetMapping("/sales-invoices/supply-totals")
    public ApiResponse<InvoiceSupplyTotalsResponse> salesTotals(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(service.salesTotals(projectId, from, to, partnerId));
    }

    /** The customers with any invoice. */
    @GetMapping("/sales-invoices/partners")
    public ApiResponse<List<InvoicePartnerResponse>> salesPartners(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.salesPartners(projectId));
    }

    /** A page of the invoices that match, newest first. */
    @GetMapping("/purchase-invoices/search")
    public ApiResponse<PurchaseInvoicePageResponse> searchPurchase(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "partnerId", required = false) String partnerId,
        @RequestParam(value = "status", required = false) String status,
        @RequestParam(value = "q", required = false) String text,
        @RequestParam(value = "limit", required = false) Integer limit,
        @RequestParam(value = "cursor", required = false) String cursor) {
        return ApiResponse.ok(service.searchPurchase(projectId, partnerId, status, text, limit, cursor));
    }

    /** Every invoice with something left to pay; one supplier's when asked. */
    @GetMapping("/purchase-invoices/open")
    public ApiResponse<List<PurchaseInvoiceResponse>> openPurchase(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(service.openPurchase(projectId, partnerId));
    }

    /** Supply amounts of a period, in all and by month; cancelled invoices are left out. */
    @GetMapping("/purchase-invoices/supply-totals")
    public ApiResponse<InvoiceSupplyTotalsResponse> purchaseTotals(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(service.purchaseTotals(projectId, from, to, partnerId));
    }

    /** The suppliers with any invoice. */
    @GetMapping("/purchase-invoices/partners")
    public ApiResponse<List<InvoicePartnerResponse>> purchasePartners(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.purchasePartners(projectId));
    }
}
