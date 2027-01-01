package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.CollectionContactRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.InvoiceCancelRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.CollectionContactResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.OverdueCustomerResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.SalesInvoiceResponse;
import org.myweb.flowmat.domain.billing.domain.entity.CollectionContact;
import org.myweb.flowmat.domain.billing.repository.CollectionContactRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Following up money past due (docs/architecture/adr/ADR-113-overdue-follow-up.md): who owes it, when they were last asked and
 * what they promised. Nothing is sent, and no balance changes.
 */
@Service
@RequiredArgsConstructor
public class CollectionService {
    private static final Set<String> METHODS = Set.of("phone", "visit", "email", "letter", "other");
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;

    private final CollectionContactRepository contacts;
    private final SalesInvoiceRepository invoices;
    private final InvoiceSearchService search;
    private final PartnerQuery partners;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** Customers with money past due today: broken promises first, then the largest amount. */
    @Transactional(readOnly = true)
    public List<OverdueCustomerResponse> overdue(String projectId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        LocalDate today = calendar.today(project);
        Map<String, List<SalesInvoiceResponse>> late = search.openSales(project, null).stream()
            .filter(one -> one.dueDate().isBefore(today))
            .collect(Collectors.groupingBy(SalesInvoiceResponse::partnerId));
        if (late.isEmpty()) {
            return List.of();
        }
        List<CollectionContact> live = contacts.findLive(project);
        Map<String, CollectionContact> last = newest(live);
        Map<String, CollectionContact> promises = newestPromises(live);
        Map<String, String> names = partners.list(project).stream()
            .collect(Collectors.toMap(PartnerView::partnerId, PartnerView::partnerName));
        List<OverdueCustomerResponse> found = new ArrayList<>();
        late.forEach((partnerId, owed) -> {
            CollectionContact contact = last.get(partnerId);
            CollectionContact promise = promises.get(partnerId);
            found.add(new OverdueCustomerResponse(partnerId, names.getOrDefault(partnerId, owed.get(0).partnerName()), sum(owed), owed.size(),
                owed.stream().map(SalesInvoiceResponse::dueDate).min(Comparator.naturalOrder()).orElseThrow(),
                contact == null ? null : response(contact), promise == null ? null : response(promise),
                promise != null && broken(promise, owed, today)));
        });
        found.sort(Comparator.comparing(OverdueCustomerResponse::promiseBroken).reversed()
            .thenComparing(OverdueCustomerResponse::pastDueAmount, Comparator.reverseOrder())
            .thenComparing(OverdueCustomerResponse::partnerName));
        return found;
    }

    /** Every contact with a customer, newest first, cancelled ones too. */
    @Transactional(readOnly = true)
    public List<CollectionContactResponse> contacts(String projectId, String partnerId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        return contacts.findOfPartner(project, required(partnerId, "partnerId")).stream().map(CollectionService::response).toList();
    }

    @Transactional
    public CollectionContactResponse record(CollectionContactRequest request) {
        if (request == null) {
            throw bad("Send the contact.");
        }
        String project = required(request.projectId(), "projectId");
        access.requireProjectWriteAccess(project);
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        String partnerId = required(request.partnerId(), "partnerId");
        invoices.lockKey(BillingLock.of(project));
        CollectionContact earlier = contacts.findByProjectIdAndRequestId(project, requestId).orElse(null);
        if (earlier != null) {
            if (!earlier.getPartnerId().equals(partnerId)) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already recorded a contact with another customer.");
            }
            return response(earlier);
        }
        if (partners.find(project, partnerId).filter(PartnerView::customer).isEmpty()) {
            throw bad("The customer was not found in this project.");
        }
        LocalDate on = request.contactedOn();
        if (on == null || on.isAfter(calendar.today(project))) {
            throw bad("contactedOn is today or a day before it.");
        }
        String method = required(request.method(), "method").toLowerCase(Locale.ROOT);
        if (!METHODS.contains(method)) {
            throw bad("method is phone, visit, email, letter or other.");
        }
        BigDecimal pastDue = sum(lateOn(search.openSales(project, partnerId), on));
        CollectionContact contact = new CollectionContact();
        contact.setContactId(ids.generate());
        contact.setProjectId(project);
        contact.setPartnerId(partnerId);
        contact.setContactedOn(on);
        contact.setMethod(method);
        contact.setNote(text(request.note(), "note", MAX_NOTE));
        contact.setPastDueAmount(pastDue);
        promise(contact, request);
        contact.setRequestId(requestId);
        contact.setCreatedBy(access.requireCurrentUserId());
        contact.setCreatedAt(now());
        return response(contacts.saveAndFlush(contact));
    }

    /** Takes a contact back; the one before it is the last again. A repeat answers the same. */
    @Transactional
    public CollectionContactResponse cancel(String contactId, InvoiceCancelRequest request) {
        String project = contacts.projectOf(contactId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(project);
        invoices.lockKey(BillingLock.of(project));
        CollectionContact contact = contacts.findById(contactId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!contact.live()) {
            return response(contact);
        }
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the contact is cancelled.");
        }
        contact.setCancelledBy(access.requireCurrentUserId());
        contact.setCancelledAt(now());
        contact.setCancelReason(reason);
        return response(contacts.saveAndFlush(contact));
    }

    /** How many customers' promised day has passed without the money, for a caller that checked access. */
    int brokenPromises(List<SalesInvoiceResponse> openSales, String projectId, LocalDate today) {
        Map<String, List<SalesInvoiceResponse>> late = openSales.stream().filter(one -> one.dueDate().isBefore(today))
            .collect(Collectors.groupingBy(SalesInvoiceResponse::partnerId));
        Map<String, CollectionContact> promises = newestPromises(contacts.findLive(projectId));
        return (int) late.entrySet().stream().filter(one -> promises.containsKey(one.getKey()))
            .filter(one -> broken(promises.get(one.getKey()), one.getValue(), today)).count();
    }

    /** The newest contact with each customer, by partner id. */
    private static Map<String, CollectionContact> newest(List<CollectionContact> newestFirst) {
        Map<String, CollectionContact> last = new HashMap<>();
        newestFirst.forEach(one -> last.putIfAbsent(one.getPartnerId(), one));
        return last;
    }

    /** The newest promise of each customer: a later contact without one does not undo it. */
    private static Map<String, CollectionContact> newestPromises(List<CollectionContact> newestFirst) {
        return newest(newestFirst.stream().filter(one -> one.getPromisedOn() != null).toList());
    }

    private static void promise(CollectionContact contact, CollectionContactRequest request) {
        if (request.promisedOn() == null) {
            if (request.promisedAmount() != null) {
                throw bad("Say by when the amount is promised.");
            }
            return;
        }
        if (request.promisedOn().isBefore(contact.getContactedOn())) {
            throw bad("promisedOn cannot be before contactedOn.");
        }
        if (contact.getPastDueAmount().signum() == 0) {
            throw new BusinessException(ErrorCode.CONFLICT, "Nothing was past due on " + contact.getContactedOn() + ", so there is nothing to promise.");
        }
        BigDecimal amount = request.promisedAmount() == null ? contact.getPastDueAmount() : Allocations.won(request.promisedAmount());
        if (amount == null) {
            throw bad("promisedAmount is whole won, more than 0.");
        }
        if (amount.compareTo(contact.getPastDueAmount()) > 0) {
            throw bad("promisedAmount is at most the " + contact.getPastDueAmount().toPlainString() + " past due.");
        }
        contact.setPromisedOn(request.promisedOn());
        contact.setPromisedAmount(amount);
    }

    /**
     * The day has passed and what was past due at the contact has gone down by less than was promised. What fell due after the
     * contact was not part of the promise.
     */
    private static boolean broken(CollectionContact contact, List<SalesInvoiceResponse> owed, LocalDate today) {
        if (!contact.getPromisedOn().isBefore(today)) {
            return false;
        }
        BigDecimal settled = contact.getPastDueAmount().subtract(sum(lateOn(owed, contact.getContactedOn())));
        return settled.compareTo(contact.getPromisedAmount()) < 0;
    }

    private static List<SalesInvoiceResponse> lateOn(List<SalesInvoiceResponse> open, LocalDate day) {
        return open.stream().filter(one -> one.dueDate().isBefore(day)).toList();
    }

    private static BigDecimal sum(List<SalesInvoiceResponse> owed) {
        return owed.stream().map(SalesInvoiceResponse::balance).filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private static CollectionContactResponse response(CollectionContact one) {
        return new CollectionContactResponse(one.getContactId(), one.getProjectId(), one.getPartnerId(), one.getContactedOn(),
            one.getMethod(), one.getNote(), one.getPastDueAmount(), one.getPromisedOn(), one.getPromisedAmount(), one.getCreatedBy(),
            one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason());
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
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
