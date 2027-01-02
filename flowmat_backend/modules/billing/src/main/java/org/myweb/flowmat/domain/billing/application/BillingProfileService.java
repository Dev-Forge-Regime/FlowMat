package org.myweb.flowmat.domain.billing.application;

import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.BillingProfileRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.BillingProfileResponse;
import org.myweb.flowmat.domain.billing.domain.entity.BillingProfile;
import org.myweb.flowmat.domain.billing.repository.BillingProfileRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.BusinessNumber;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The company's own business details, one per project (docs/architecture/adr/ADR-056-sales-invoices.md decision 2): the supplier
 * on its invoices and the sender on its delivery notes. The name and a business number that passes its check digit are required.
 */
@Service
@RequiredArgsConstructor
public class BillingProfileService {
    private final BillingProfileRepository profiles;
    private final ProjectAccess access;

    /** The project's details; empty before they are first saved. */
    @Transactional(readOnly = true)
    public Optional<BillingProfileResponse> get(String projectId) {
        access.requireProjectReadAccess(projectId);
        return profiles.findById(projectId).map(BillingProfileService::response);
    }

    /** Saves the details whole, from the version the form loaded (none for the first save); of two saves from one version the second is refused. */
    @Transactional
    public BillingProfileResponse save(String projectId, BillingProfileRequest request) {
        access.requireProjectWriteAccess(projectId);
        if (request == null) {
            throw bad("Send the company's details.");
        }
        profiles.lockKey("billing-profile|" + projectId);
        BillingProfile profile = profiles.findById(projectId).orElse(null);
        Long seen = profile == null ? null : profile.getVersion();
        if (!java.util.Objects.equals(seen, request.expectedVersion())) {
            throw new BusinessException(ErrorCode.CONFLICT, "The company's details changed since they were opened; reload them and try again.");
        }
        String name = text(request.companyName(), "companyName", 100);
        if (name == null) {
            throw bad("Name the company.");
        }
        String digits = BusinessNumber.digits(request.businessNumber());
        if (digits == null) {
            throw bad("businessNumber is ten digits, like 123-45-67890.");
        }
        if (!BusinessNumber.valid(digits)) {
            throw bad("Business number " + BusinessNumber.formatted(digits) + " does not pass its check digit; check it against the registration.");
        }
        String email = text(request.email(), "email", 100);
        if (email != null && !email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) {
            throw bad("email is like name@example.com.");
        }
        if (profile == null) {
            profile = new BillingProfile();
            profile.setProjectId(projectId);
            profile.setVersion(0);
        } else {
            profile.setVersion(profile.getVersion() + 1);
        }
        profile.setCompanyName(name);
        profile.setBusinessNumber(digits);
        profile.setRepresentative(text(request.representative(), "representative", 50));
        profile.setAddress(text(request.address(), "address", 200));
        profile.setBusinessType(text(request.businessType(), "businessType", 50));
        profile.setBusinessItem(text(request.businessItem(), "businessItem", 50));
        profile.setEmail(email);
        profile.setUpdatedBy(access.requireCurrentUserId());
        profile.setUpdatedAt(OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS));
        return response(profiles.saveAndFlush(profile));
    }

    private static BillingProfileResponse response(BillingProfile profile) {
        return new BillingProfileResponse(profile.getProjectId(), profile.getCompanyName(), BusinessNumber.formatted(profile.getBusinessNumber()),
            profile.getRepresentative(), profile.getAddress(), profile.getBusinessType(), profile.getBusinessItem(), profile.getEmail(),
            profile.getVersion(), profile.getUpdatedBy(), profile.getUpdatedAt());
    }

    private static String text(String value, String field, int max) {
        StorableText.require(value, field);
        String trimmed = value == null || value.isBlank() ? null : value.trim();
        if (trimmed != null && trimmed.length() > max) {
            throw bad(field + " must be at most " + max + " characters.");
        }
        return trimmed;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
