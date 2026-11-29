package org.myweb.flowmat.domain.partner.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerCommand;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
class PartnerCommandImpl implements PartnerCommand {
    private final PartnerService partners;

    @Override
    @Transactional
    public PartnerView addSupplier(String projectId, String name) {
        return partners.addSupplier(projectId, name);
    }

    @Override
    @Transactional
    public PartnerView changeSupplier(String projectId, String partnerId, long expectedVersion, String name, boolean active) {
        return partners.changeSupplier(projectId, partnerId, expectedVersion, name, active);
    }
}
