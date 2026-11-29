package org.myweb.flowmat.domain.partner.application;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.api.dto.request.PartnerRequest;
import org.myweb.flowmat.domain.partner.api.dto.response.PartnerResponse;
import org.myweb.flowmat.domain.partner.domain.entity.Partner;
import org.myweb.flowmat.domain.partner.repository.PartnerRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The customers and suppliers a project deals with, in one list (docs/architecture/adr/ADR-051-partner.md). A partner has a
 * name of its own in the project, a code of its own when it has one, and at least one role.
 */
@Service
@RequiredArgsConstructor
public class PartnerService {
    private static final String KEY = "partner|";
    private static final int MAX_CODE = 30;
    private static final int MAX_NAME = 100;
    private static final int MAX_PERSON = 50;
    private static final int MAX_PHONE = 30;
    private static final int MAX_EMAIL = 100;
    private static final int MAX_ADDRESS = 200;
    private static final int MAX_NOTE = 500;
    private static final int MAX_TERMS_DAYS = 365;

    private final PartnerRepository partners;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /**
     * By name, ignoring case. A role keeps only partners with it; a search looks in the name, code, business number and contact;
     * switched-off partners are left out unless asked for.
     */
    @Transactional(readOnly = true)
    public List<PartnerResponse> list(String projectId, String role, String search, boolean includeInactive) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        String wanted = role == null || role.isBlank() ? null : role.trim().toLowerCase(Locale.ROOT);
        if (wanted != null && !wanted.equals("customer") && !wanted.equals("supplier")) {
            throw bad("role is customer or supplier.");
        }
        String needle = search == null || search.isBlank() ? null : search.trim().toLowerCase(Locale.ROOT);
        String digits = needle == null ? null : needle.replaceAll("[\\s-]", "");
        return partners.findAllByProjectId(project).stream()
            .filter(partner -> includeInactive || partner.isActive())
            .filter(partner -> wanted == null || (wanted.equals("customer") ? partner.isCustomer() : partner.isSupplier()))
            .filter(partner -> needle == null || matches(partner, needle, digits))
            .sorted(Comparator.comparing((Partner one) -> one.getPartnerName().toLowerCase(Locale.ROOT)).thenComparing(Partner::getPartnerId))
            .map(PartnerService::response)
            .toList();
    }

    @Transactional(readOnly = true)
    public PartnerResponse get(String partnerId) {
        Partner partner = partners.findById(partnerId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(partner.getProjectId());
        return response(partner);
    }

    /** A new, active partner. */
    @Transactional
    public PartnerResponse create(PartnerRequest request) {
        if (request == null) {
            throw bad("Send the partner.");
        }
        String projectId = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(projectId);
        Partner partner = new Partner();
        partner.setPartnerId(ids.generate());
        partner.setProjectId(projectId);
        fill(partner, request);
        partner.setActiveYn("Y");
        partner.setVersion(0);
        partners.lockKey(KEY + projectId);
        requireFree(partner, null);
        partner.setCreatedBy(access.requireCurrentUserId());
        partner.setCreatedAt(OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS));
        return response(partners.saveAndFlush(partner));
    }

    /** Changes a partner whole, from the version the editor loaded. */
    @Transactional
    public PartnerResponse update(String partnerId, PartnerRequest request) {
        Partner partner = partners.findForUpdate(partnerId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(partner.getProjectId());
        if (request == null) {
            throw bad("Send the partner.");
        }
        if (request.expectedVersion() == null) {
            throw bad("expectedVersion is required.");
        }
        if (partner.getVersion() != request.expectedVersion()) {
            throw new BusinessException(ErrorCode.CONFLICT, partner.getPartnerName() + " changed since it was opened; reload it and try again.");
        }
        Partner changed = new Partner();
        changed.setProjectId(partner.getProjectId());
        fill(changed, request);
        partners.lockKey(KEY + partner.getProjectId());
        // Before the row changes, so the check's query does not flush a clashing name or code first.
        requireFree(changed, partner.getPartnerId());
        fill(partner, request);
        if (request.active() != null) {
            partner.setActiveYn(request.active() ? "Y" : "N");
        }
        partner.setVersion(partner.getVersion() + 1);
        partner.setUpdatedBy(access.requireCurrentUserId());
        partner.setUpdatedAt(OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS));
        return response(partners.saveAndFlush(partner));
    }

    private static boolean matches(Partner partner, String needle, String digits) {
        return contains(partner.getPartnerName(), needle) || contains(partner.getPartnerCode(), needle)
            || contains(partner.getContactName(), needle) || contains(partner.getRepresentative(), needle)
            || (!digits.isEmpty() && partner.getBusinessNumber() != null && partner.getBusinessNumber().contains(digits));
    }

    private static boolean contains(String value, String needle) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(needle);
    }

    private void requireFree(Partner partner, String partnerId) {
        partners.findByName(partner.getProjectId(), partner.getPartnerName())
            .filter(other -> !other.getPartnerId().equals(partnerId))
            .ifPresent(other -> {
                throw new BusinessException(ErrorCode.CONFLICT, other.getPartnerName() + " is already a partner of this project.");
            });
        if (partner.getPartnerCode() != null) {
            partners.findByCode(partner.getProjectId(), partner.getPartnerCode())
                .filter(other -> !other.getPartnerId().equals(partnerId))
                .ifPresent(other -> {
                    throw new BusinessException(ErrorCode.CONFLICT, "Code " + other.getPartnerCode() + " is " + other.getPartnerName() + "'s.");
                });
        }
    }

    private static void fill(Partner partner, PartnerRequest request) {
        String name = text(request.partnerName(), "partnerName", MAX_NAME);
        if (name == null) {
            throw bad("Name the partner.");
        }
        boolean customer = Boolean.TRUE.equals(request.customer());
        boolean supplier = Boolean.TRUE.equals(request.supplier());
        if (!customer && !supplier) {
            throw bad("A partner is a customer, a supplier or both.");
        }
        partner.setPartnerName(name);
        partner.setPartnerCode(text(request.partnerCode(), "partnerCode", MAX_CODE));
        partner.setCustomerYn(customer ? "Y" : "N");
        partner.setSupplierYn(supplier ? "Y" : "N");
        partner.setBusinessNumber(businessNumber(request.businessNumber()));
        partner.setRepresentative(text(request.representative(), "representative", MAX_PERSON));
        partner.setContactName(text(request.contactName(), "contactName", MAX_PERSON));
        partner.setPhone(text(request.phone(), "phone", MAX_PHONE));
        partner.setEmail(email(request.email()));
        partner.setAddress(text(request.address(), "address", MAX_ADDRESS));
        partner.setPaymentTermsDays(terms(request.paymentTermsDays()));
        partner.setNote(text(request.note(), "note", MAX_NOTE));
    }

    private static String businessNumber(String typed) {
        StorableText.require(typed, "businessNumber");
        if (typed == null || typed.isBlank()) {
            return null;
        }
        String digits = BusinessNumber.digits(typed);
        if (digits == null) {
            throw bad("businessNumber is ten digits, like 123-45-67890.");
        }
        if (!BusinessNumber.valid(digits)) {
            throw bad("Business number " + BusinessNumber.formatted(digits) + " does not pass its check digit; check it against the registration.");
        }
        return digits;
    }

    private static String email(String typed) {
        String email = text(typed, "email", MAX_EMAIL);
        if (email != null && !email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) {
            throw bad("email is like name@example.com.");
        }
        return email;
    }

    private static Integer terms(BigDecimal days) {
        if (days == null) {
            return null;
        }
        if (days.signum() < 0 || days.compareTo(BigDecimal.valueOf(MAX_TERMS_DAYS)) > 0 || days.stripTrailingZeros().scale() > 0) {
            throw bad("paymentTermsDays is a whole number of days from 0 to " + MAX_TERMS_DAYS + ".");
        }
        return days.intValueExact();
    }

    private static PartnerResponse response(Partner partner) {
        return new PartnerResponse(partner.getPartnerId(), partner.getProjectId(), partner.getPartnerCode(), partner.getPartnerName(),
            partner.isCustomer(), partner.isSupplier(), BusinessNumber.formatted(partner.getBusinessNumber()), partner.getRepresentative(),
            partner.getContactName(), partner.getPhone(), partner.getEmail(), partner.getAddress(), partner.getPaymentTermsDays(),
            partner.getNote(), partner.isActive(), partner.getVersion(), partner.getCreatedBy(), partner.getCreatedAt(),
            partner.getUpdatedBy(), partner.getUpdatedAt());
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw bad(field + " is required.");
        }
        return value.trim();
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
