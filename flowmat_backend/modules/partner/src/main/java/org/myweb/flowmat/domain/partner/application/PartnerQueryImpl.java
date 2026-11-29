package org.myweb.flowmat.domain.partner.application;

import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.partner.repository.PartnerRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
class PartnerQueryImpl implements PartnerQuery {
    private final PartnerRepository partners;

    @Override
    @Transactional(readOnly = true)
    public Optional<PartnerView> find(String projectId, String partnerId) {
        if (projectId == null || partnerId == null) {
            return Optional.empty();
        }
        return partners.findById(partnerId)
            .filter(partner -> partner.getProjectId().equals(projectId))
            .map(partner -> new PartnerView(partner.getPartnerId(), partner.getProjectId(), partner.getPartnerName(),
                partner.isCustomer(), partner.isSupplier(), partner.isActive()));
    }
}
