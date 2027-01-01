package org.myweb.flowmat.domain.billing.api;

import java.util.List;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.CollectionContactRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.CollectionContactResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.OverdueCustomerResponse;
import org.myweb.flowmat.domain.billing.application.CollectionService;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Following up money past due (docs/architecture/adr/ADR-113-overdue-follow-up.md). */
@RestController
@RequiredArgsConstructor
public class CollectionController {

    private final CollectionService service;

    @GetMapping("/overdue-customers")
    public ApiResponse<List<OverdueCustomerResponse>> overdue(@RequestParam(value = "projectId", required = false) String projectId) {
        return ApiResponse.ok(service.overdue(projectId));
    }

    @GetMapping("/collection-contacts")
    public ApiResponse<List<CollectionContactResponse>> contacts(@RequestParam(value = "projectId", required = false) String projectId,
                                                                 @RequestParam(value = "partnerId", required = false) String partnerId) {
        return ApiResponse.ok(service.contacts(projectId, partnerId));
    }

    @PostMapping("/collection-contacts")
    public ApiResponse<CollectionContactResponse> record(@RequestBody(required = false) CollectionContactRequest request) {
        return ApiResponse.ok(service.record(request));
    }

    @PostMapping("/collection-contacts/{contactId}/cancel")
    public ApiResponse<CollectionContactResponse> cancel(@PathVariable("contactId") String contactId,
                                                         @RequestBody(required = false) InvoiceCancelRequest request) {
        return ApiResponse.ok(service.cancel(contactId, request));
    }
}
