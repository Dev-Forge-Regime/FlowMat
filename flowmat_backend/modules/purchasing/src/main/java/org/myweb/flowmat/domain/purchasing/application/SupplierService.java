package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerCommand;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.purchasing.api.dto.request.SupplierRequest;
import org.myweb.flowmat.domain.purchasing.api.dto.response.SupplierResponse;
import org.myweb.flowmat.domain.purchasing.domain.entity.Supplier;
import org.myweb.flowmat.domain.purchasing.repository.SupplierRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The suppliers a project buys from (docs/architecture/adr/ADR-027-purchasing.md decision 10, docs/domain/purchasing.md
 * PO18-PO21). A supplier is a partner with the supplier role (docs/architecture/adr/ADR-052-supplier-is-partner.md): the
 * partner holds its name, contact details and whether it is on; purchasing keeps its lead time and note. Without any supplier,
 * a purchase order names its supplier freely; once the project lists one, orders name an active supplier as the list spells it,
 * as new stock follows the location list.
 */
@Service
@RequiredArgsConstructor
public class SupplierService {
    private static final int MAX_NOTE = 500;
    private static final int MAX_LEAD_DAYS = 365;

    private final SupplierRepository suppliers;
    private final SupplierDirectory directory;
    private final PartnerCommand partners;
    private final ProjectAccess access;

    /** By name, ignoring case; switched-off suppliers too. */
    @Transactional(readOnly = true)
    public List<SupplierResponse> list(String projectId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        return directory.all(project).stream()
            .sorted(Comparator.comparing((SupplierDirectory.Entry one) -> one.name().toLowerCase(Locale.ROOT))
                .thenComparing(SupplierDirectory.Entry::id))
            .map(SupplierService::response)
            .toList();
    }

    /**
     * A new, active supplier (PO18): a new partner with the supplier role, or the supplier role for the partner already named so
     * (ADR-052 decision 5), with these terms.
     */
    @Transactional
    public SupplierResponse create(SupplierRequest request) {
        if (request == null) {
            throw bad("Send the supplier.");
        }
        String projectId = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(projectId);
        refuseContact(request);
        Integer leadTime = leadTime(request.leadTimeDays());
        String note = text(request.note(), "note", MAX_NOTE);
        PartnerView partner = partners.addSupplier(projectId, request.supplierName());
        // A partner that bought from before may have terms already; they take the ones sent.
        Supplier terms = directory.lockTerms(partner.partnerId()).map(found -> {
            if (!Objects.equals(found.getLeadTimeDays(), leadTime) || !Objects.equals(found.getNote(), note)) {
                found.setLeadTimeDays(leadTime);
                found.setNote(note);
                touch(found);
            }
            return found;
        }).orElseGet(() -> {
            Supplier created = SupplierDirectory.newTerms(partner, access.requireCurrentUserId());
            created.setLeadTimeDays(leadTime);
            created.setNote(note);
            return created;
        });
        return response(new SupplierDirectory.Entry(partner, suppliers.saveAndFlush(terms)));
    }

    /**
     * Changes a supplier whole, from the version the editor loaded (PO19): the name and whether it is on change the partner
     * (ADR-052 decision 4), the lead time and note change the terms. The version rises with what changed, and not when nothing
     * did. Purchase orders keep the name they were given.
     */
    @Transactional
    public SupplierResponse update(String supplierId, SupplierRequest request) {
        SupplierDirectory.Entry entry = directory.byId(supplierId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        String projectId = entry.partner().projectId();
        access.requireProjectWriteAccess(projectId);
        if (request == null) {
            throw bad("Send the supplier.");
        }
        if (request.expectedVersion() == null) {
            throw bad("expectedVersion is required.");
        }
        refuseContact(request);
        Integer leadTime = leadTime(request.leadTimeDays());
        String note = text(request.note(), "note", MAX_NOTE);
        // Read again under the terms' lock, so two saves from the same version cannot both pass.
        Supplier terms = directory.lockTerms(supplierId)
            .orElseGet(() -> SupplierDirectory.newTerms(entry.partner(), access.requireCurrentUserId()));
        SupplierDirectory.Entry current = directory.byId(projectId, supplierId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (current.partner().version() + terms.getVersion() != request.expectedVersion()) {
            throw new BusinessException(ErrorCode.CONFLICT, current.name() + " changed since it was opened; reload it and try again.");
        }
        PartnerView partner = partners.changeSupplier(projectId, supplierId, current.partner().version(), request.supplierName(),
            request.active() == null ? current.active() : request.active());
        boolean known = current.terms() != null;
        if (!Objects.equals(terms.getLeadTimeDays(), leadTime) || !Objects.equals(terms.getNote(), note)) {
            terms.setLeadTimeDays(leadTime);
            terms.setNote(note);
            touch(terms);
        } else if (!known) {
            // No terms before and none sent: nothing for purchasing to keep yet.
            return response(new SupplierDirectory.Entry(partner, null));
        }
        return response(new SupplierDirectory.Entry(partner, suppliers.saveAndFlush(terms)));
    }

    /**
     * The supplier a purchase order is to carry, by name (PO20, PO20a): as typed and with no id while the project lists no
     * supplier; else the listed supplier's id and its name as the list spells it. A name missing from the list is refused, and
     * so is an inactive supplier.
     */
    public Chosen choose(String projectId, String name) {
        if (!directory.any(projectId)) {
            return new Chosen(null, name);
        }
        SupplierDirectory.Entry found = directory.byName(projectId, name).orElseThrow(() -> bad("Supplier " + name
            + " is not in this project's supplier list. Add it under Inventory > Purchasing > Suppliers, or make the partner a"
            + " supplier under Partners, first."));
        return active(found);
    }

    /**
     * The supplier a purchase order is to carry, by its id (PO20a): a supplier of this project, active. An id of another
     * project's supplier, or of none, is refused like a name missing from the list.
     */
    public Chosen chooseById(String projectId, String supplierId) {
        SupplierDirectory.Entry found = directory.byId(projectId, supplierId)
            .orElseThrow(() -> bad("Choose a supplier of this project."));
        return active(found);
    }

    private static Chosen active(SupplierDirectory.Entry found) {
        if (!found.active()) {
            throw new BusinessException(ErrorCode.CONFLICT, "Supplier " + found.name() + " is inactive.");
        }
        return new Chosen(found.id(), found.name());
    }

    /** A purchase order's supplier: the partner's id, null while the project lists no supplier, and the name it carries. */
    public record Chosen(String supplierId, String name) {
    }

    /** Contact details are the partner's (ADR-052 decision 3); a request that still sends them is told where they went. */
    private static void refuseContact(SupplierRequest request) {
        if (request.contact() != null && !request.contact().isBlank()) {
            throw bad("A supplier's contact details are kept on its partner; change them under Partners.");
        }
    }

    private void touch(Supplier terms) {
        terms.setVersion(terms.getVersion() + 1);
        terms.setUpdatedBy(access.requireCurrentUserId());
        terms.setUpdatedAt(OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS));
    }

    private static Integer leadTime(BigDecimal days) {
        if (days == null) {
            return null;
        }
        if (days.signum() < 0 || days.compareTo(BigDecimal.valueOf(MAX_LEAD_DAYS)) > 0 || days.stripTrailingZeros().scale() > 0) {
            throw bad("leadTimeDays is a whole number of days from 0 to " + MAX_LEAD_DAYS + ".");
        }
        return days.intValueExact();
    }

    private static SupplierResponse response(SupplierDirectory.Entry entry) {
        PartnerView partner = entry.partner();
        Supplier terms = entry.terms();
        return new SupplierResponse(entry.id(), partner.projectId(), entry.name(), entry.contact(),
            terms == null ? null : terms.getLeadTimeDays(), terms == null ? null : terms.getNote(), entry.active(), entry.version(),
            partner.createdBy(), partner.createdAt(), terms == null || terms.getUpdatedAt() == null ? partner.updatedBy() : terms.getUpdatedBy(),
            terms == null || terms.getUpdatedAt() == null ? partner.updatedAt() : terms.getUpdatedAt());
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
