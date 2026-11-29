package org.myweb.flowmat.domain.purchasing.application;

import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.purchasing.domain.entity.Supplier;
import org.myweb.flowmat.domain.purchasing.repository.SupplierRepository;
import org.springframework.stereotype.Component;

/**
 * The suppliers as purchasing sees them (docs/architecture/adr/ADR-052-supplier-is-partner.md decisions 2-3): the partners with
 * the supplier role, and the partners that have purchasing terms, each with its terms when it has any. No access check.
 */
@Component
@RequiredArgsConstructor
public class SupplierDirectory {
    private static final String TERMS_KEY = "supplier-terms|";

    private final PartnerQuery partners;
    private final SupplierRepository terms;

    /** A supplier: the partner, with its purchasing terms or none yet. */
    record Entry(PartnerView partner, Supplier terms) {
        String id() {
            return partner.partnerId();
        }

        String name() {
            return partner.partnerName();
        }

        /** Purchase orders and usual suppliers may name it: the partner is switched on and has the supplier role. */
        boolean active() {
            return partner.active() && partner.supplier();
        }

        /** The partner's version and the terms' together; both only rise, so a change to either changes the sum. */
        long version() {
            return partner.version() + (terms == null ? 0 : terms.getVersion());
        }

        /** The partner's contact person, phone and e-mail, as one line; null when it has none. */
        String contact() {
            String joined = Stream.of(partner.contactName(), partner.phone(), partner.email())
                .filter(value -> value != null && !value.isBlank())
                .collect(Collectors.joining(" · "));
            return joined.isEmpty() ? null : joined;
        }
    }

    List<Entry> all(String projectId) {
        Map<String, Supplier> byId = terms.findAllByProjectId(projectId).stream()
            .collect(Collectors.toMap(Supplier::getSupplierId, Function.identity()));
        return partners.list(projectId).stream()
            .filter(partner -> partner.supplier() || byId.containsKey(partner.partnerId()))
            .map(partner -> new Entry(partner, byId.get(partner.partnerId())))
            .toList();
    }

    Optional<Entry> byId(String projectId, String supplierId) {
        return partners.find(projectId, supplierId).flatMap(this::entry);
    }

    /** The supplier with this id, in whichever project it is. */
    Optional<Entry> byId(String supplierId) {
        return partners.findById(supplierId).flatMap(this::entry);
    }

    Optional<Entry> byName(String projectId, String name) {
        return partners.findByName(projectId, name).flatMap(this::entry);
    }

    /** Whether the project lists any supplier, switched-off ones included (PO20). */
    boolean any(String projectId) {
        return terms.existsByProjectId(projectId) || partners.list(projectId).stream().anyMatch(PartnerView::supplier);
    }

    /**
     * The supplier's terms, locked for the rest of the transaction; one at a time per supplier, so two first writes do not both
     * insert. Empty when it has none yet.
     */
    Optional<Supplier> lockTerms(String supplierId) {
        terms.lockKey(TERMS_KEY + supplierId);
        return terms.findForUpdate(supplierId);
    }

    /** Empty terms for a supplier that has none, under the partner's id; not saved yet. Call {@link #lockTerms} first. */
    static Supplier newTerms(PartnerView partner, String actor) {
        Supplier created = new Supplier();
        created.setSupplierId(partner.partnerId());
        created.setProjectId(partner.projectId());
        created.setVersion(0);
        created.setCreatedBy(actor);
        created.setCreatedAt(OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS));
        return created;
    }

    private Optional<Entry> entry(PartnerView partner) {
        Supplier found = terms.findById(partner.partnerId()).orElse(null);
        return partner.supplier() || found != null ? Optional.of(new Entry(partner, found)) : Optional.empty();
    }
}
