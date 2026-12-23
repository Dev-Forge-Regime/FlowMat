package org.myweb.flowmat.domain.billing.application;

import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.DepositorMemoryResponse;
import org.myweb.flowmat.domain.billing.domain.entity.BankDepositorMemory;
import org.myweb.flowmat.domain.billing.repository.BankDepositorMemoryRepository;
import org.myweb.flowmat.domain.billing.repository.SalesInvoiceRepository;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerQuery;
import org.myweb.flowmat.domain.partner.application.publicapi.PartnerView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The depositor names remembered for a project (docs/architecture/adr/ADR-093-bank-depositor-memory.md). The names can be
 * people's: only those who may record deposits see or forget them, and they are never written to a log.
 */
@Service
@RequiredArgsConstructor
@Transactional
public class DepositorMemories {
    static final int MAX_NAME = 200;

    private final BankDepositorMemoryRepository memories;
    private final SalesInvoiceRepository invoices;
    private final PartnerQuery partners;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** The project's memory by name key, for one import. The caller has checked access. */
    Map<String, List<BankDepositorMemory>> byKey(String projectId) {
        return memories.findAllByProjectId(projectId).stream()
            .collect(Collectors.groupingBy(BankDepositorMemory::getDepositorKey, HashMap::new,
                Collectors.toCollection(ArrayList::new)));
    }

    /** Ties the name to the customer, keeping any other customer it was tied to. The caller holds the billing lock. */
    void remember(String projectId, Map<String, List<BankDepositorMemory>> known, String key, String name, String partnerId) {
        if (key.isEmpty() || key.length() > MAX_NAME) {
            return;
        }
        List<BankDepositorMemory> same = known.computeIfAbsent(key, unused -> new ArrayList<>());
        BankDepositorMemory row = same.stream().filter(one -> one.getPartnerId().equals(partnerId)).findFirst().orElseGet(() -> {
            BankDepositorMemory fresh = new BankDepositorMemory();
            fresh.setMemoryId(ids.generate());
            fresh.setProjectId(projectId);
            fresh.setDepositorKey(key);
            fresh.setPartnerId(partnerId);
            same.add(fresh);
            return fresh;
        });
        row.setDepositorName(name.length() > MAX_NAME ? name.substring(0, MAX_NAME) : name);
        row.setUpdatedBy(access.requireCurrentUserId());
        row.setUpdatedAt(OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS));
        // The same object is updated if the name comes again in this file.
        same.set(same.indexOf(row), memories.saveAndFlush(row));
    }

    public List<DepositorMemoryResponse> list(String projectId) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectWriteAccess(project);
        Map<String, PartnerView> partnerOf = partners.list(project).stream()
            .collect(Collectors.toMap(PartnerView::partnerId, Function.identity()));
        return memories.findAllByProjectId(project).stream()
            .filter(one -> partnerOf.containsKey(one.getPartnerId()))
            .sorted(Comparator.comparing(BankDepositorMemory::getDepositorName).thenComparing(BankDepositorMemory::getPartnerId))
            .map(one -> new DepositorMemoryResponse(one.getMemoryId(), one.getDepositorName(), one.getPartnerId(),
                partnerOf.get(one.getPartnerId()).partnerName(), partnerOf.get(one.getPartnerId()).active(), one.getUpdatedAt()))
            .toList();
    }

    /** Forgets one pairing; forgetting what is already gone is fine. */
    public void forget(String projectId, String memoryId) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        String project = projectId.trim();
        access.requireProjectWriteAccess(project);
        invoices.lockKey(BillingLock.of(project));
        memories.findById(memoryId).filter(one -> one.getProjectId().equals(project)).ifPresent(memories::delete);
    }
}
