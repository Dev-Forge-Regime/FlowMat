package org.myweb.flowmat.domain.billing.api;

import java.time.LocalDate;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.TradeDocumentsResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.TradeStatusResponse;
import org.myweb.flowmat.domain.billing.application.TradeStatusService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** What was sold and bought, by partner and item (docs/architecture/adr/ADR-121-trade-status.md). */
@RestController
@RequiredArgsConstructor
public class TradeStatusController {

    private final TradeStatusService service;

    @GetMapping("/trade-status")
    public ApiResponse<TradeStatusResponse> status(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "side", required = false) String side,
        @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @RequestParam(value = "by", required = false) String by,
        @RequestParam(value = "beside", required = false) String beside) {
        return ApiResponse.ok(service.status(projectId, side, from, to, by, beside));
    }

    /** The documents behind one row, or all of the period. */
    @GetMapping("/trade-status/documents")
    public ApiResponse<TradeDocumentsResponse> documents(@RequestParam(value = "projectId", required = false) String projectId,
        @RequestParam(value = "side", required = false) String side,
        @RequestParam(value = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam(value = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
        @RequestParam(value = "partnerId", required = false) String partnerId,
        @RequestParam(value = "itemId", required = false) String itemId,
        @RequestParam(value = "unitCode", required = false) String unitCode) {
        return ApiResponse.ok(service.documents(projectId, side, from, to, partnerId, itemId, unitCode));
    }
}
