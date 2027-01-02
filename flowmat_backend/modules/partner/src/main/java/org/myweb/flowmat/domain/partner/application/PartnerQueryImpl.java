package org.myweb.flowmat.domain.partner.application;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.application.publicapi.BusinessNumber;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerBilling;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerKey;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.partner.domain.entity.Partner;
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
            .map(PartnerService::view);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<PartnerBilling> billingDetails(String projectId, String partnerId) {
        if (projectId == null || partnerId == null) {
            return Optional.empty();
        }
        return partners.findById(partnerId)
            .filter(partner -> partner.getProjectId().equals(projectId))
            .map(partner -> new PartnerBilling(partner.getPartnerId(), partner.getPartnerName(), partner.isCustomer(), partner.isActive(),
                BusinessNumber.formatted(partner.getBusinessNumber()), partner.getRepresentative(), partner.getAddress(),
                partner.getEmail(), partner.getPaymentTermsDays()));
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<BigDecimal> creditLimit(String projectId, String partnerId) {
        if (projectId == null || partnerId == null) {
            return Optional.empty();
        }
        return partners.findById(partnerId)
            .filter(partner -> partner.getProjectId().equals(projectId))
            .map(Partner::getCreditLimit);
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<PartnerView> findById(String partnerId) {
        return partnerId == null ? Optional.empty() : partners.findById(partnerId).map(PartnerService::view);
    }

    @Override
    @Transactional(readOnly = true)
    public List<PartnerView> list(String projectId) {
        return projectId == null ? List.of() : partners.findAllByProjectId(projectId).stream().map(PartnerService::view).toList();
    }

    @Override
    @Transactional(readOnly = true)
    public Map<String, Integer> paymentTermsDays(String projectId) {
        return projectId == null ? Map.of() : partners.findAllByProjectId(projectId).stream()
            .filter(partner -> partner.getPaymentTermsDays() != null)
            .collect(Collectors.toMap(Partner::getPartnerId, Partner::getPaymentTermsDays));
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<PartnerView> findByName(String projectId, String name) {
        if (projectId == null || name == null || name.isBlank()) {
            return Optional.empty();
        }
        return partners.findByName(projectId, name.trim()).map(PartnerService::view);
    }

    @Override
    @Transactional(readOnly = true)
    public List<PartnerKey> keys(String projectId) {
        return projectId == null ? List.of() : partners.findAllByProjectId(projectId).stream()
            .map(partner -> new PartnerKey(partner.getPartnerId(), partner.getPartnerName(), partner.getPartnerCode(),
                partner.getBusinessNumber(), partner.isCustomer(), partner.isSupplier())).toList();
    }
}
