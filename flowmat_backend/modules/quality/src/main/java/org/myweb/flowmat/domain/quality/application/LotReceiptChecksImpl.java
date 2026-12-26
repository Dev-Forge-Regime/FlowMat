package org.myweb.flowmat.domain.quality.application;

import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotReceiptChecks;
import org.myweb.flowmat.domain.quality.domain.entity.InspectionStandard;
import org.myweb.flowmat.domain.quality.domain.entity.QualityInspection;
import org.myweb.flowmat.domain.quality.repository.InspectionStandardRepository;
import org.myweb.flowmat.domain.quality.repository.QualityInspectionRepository;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** The receipt checks of LOTs against their latest inspections (docs/domain/inspection-standard.md). */
@Component
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class LotReceiptChecksImpl implements LotReceiptChecks {

    private static final String NOT_DELETED = "N";
    private static final String YES = "Y";
    private static final Comparator<QualityInspection> NEWEST_FIRST =
        Comparator.comparing(QualityInspection::getInspectedAt, Comparator.nullsLast(Comparator.reverseOrder()));

    private final InspectionStandardRepository standards;
    private final QualityInspectionRepository inspections;

    @Override
    public Set<String> checkedItems(String projectId) {
        return standards.findAllByProjectIdAndDeletedYn(projectId, NOT_DELETED).stream().filter(LotReceiptChecksImpl::atReceipt)
            .map(InspectionStandard::getItemId).collect(Collectors.toSet());
    }

    @Override
    public Map<String, Open> open(Map<String, String> itemOfLot) {
        if (itemOfLot.isEmpty()) {
            return Map.of();
        }
        Map<String, List<InspectionStandard>> byItem = standards.findAllByItemIdInAndDeletedYn(Set.copyOf(itemOfLot.values()), NOT_DELETED).stream()
            .filter(LotReceiptChecksImpl::atReceipt).collect(Collectors.groupingBy(InspectionStandard::getItemId));
        Map<String, List<QualityInspection>> byLot = inspections.findAllByLotIdIn(itemOfLot.keySet()).stream()
            .collect(Collectors.groupingBy(QualityInspection::getLotId));
        Map<String, Open> open = new HashMap<>();
        itemOfLot.forEach((lotId, itemId) -> {
            int missing = 0;
            int failed = 0;
            for (InspectionStandard standard : byItem.getOrDefault(itemId, List.of())) {
                Optional<QualityInspection> latest = latest(standard, byLot.getOrDefault(lotId, List.of()));
                if (latest.isEmpty()) {
                    missing += required(standard) ? 1 : 0;
                } else if (QualityInspection.FAIL.equals(latest.get().getResultStatus())) {
                    failed++;
                }
            }
            if (missing > 0 || failed > 0) {
                open.put(lotId, new Open(missing, failed));
            }
        });
        return open;
    }

    /** An active check for receipt or any stage. */
    static boolean atReceipt(InspectionStandard standard) {
        return YES.equals(standard.getActiveYn()) && !"production".equals(standard.getStage());
    }

    static boolean required(InspectionStandard standard) {
        return YES.equals(standard.getRequiredYn());
    }

    /** The latest of a LOT's inspections that followed the standard, or names no standard but is the same check of the same item. */
    static Optional<QualityInspection> latest(InspectionStandard standard, Collection<QualityInspection> ofLot) {
        return ofLot.stream().filter(one -> follows(one, standard)).min(NEWEST_FIRST);
    }

    private static boolean follows(QualityInspection inspection, InspectionStandard standard) {
        if (inspection.getStandardId() != null) {
            return inspection.getStandardId().equals(standard.getStandardId());
        }
        return standard.getItemId().equals(inspection.getItemId())
            && standard.getInspectionType().equalsIgnoreCase(inspection.getInspectionType());
    }
}
