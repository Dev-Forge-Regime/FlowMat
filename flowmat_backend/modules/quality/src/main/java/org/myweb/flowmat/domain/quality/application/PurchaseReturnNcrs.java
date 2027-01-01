package org.myweb.flowmat.domain.quality.application;

import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ReturnNcrSource;
import org.myweb.flowmat.domain.quality.application.publicapi.NonconformityQuery;
import org.springframework.stereotype.Component;

/** The nonconformity a purchase return names, for purchasing (docs/domain/purchasing.md PO42). */
@Component
@RequiredArgsConstructor
class PurchaseReturnNcrs implements ReturnNcrSource {

    private final NonconformityQuery ncrs;

    @Override
    public Optional<ReturnNcr> findProjectNcr(String projectId, String nonconformityId) {
        return ncrs.findProjectNcr(projectId, nonconformityId)
            .map(ncr -> new ReturnNcr(ncr.nonconformityId(), ncr.ncrNo(), ncr.status(), ncr.disposition(), ncr.itemId(), ncr.lotId()));
    }
}
