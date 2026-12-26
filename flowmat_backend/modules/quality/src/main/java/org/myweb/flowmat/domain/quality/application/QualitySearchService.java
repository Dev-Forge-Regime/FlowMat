package org.myweb.flowmat.domain.quality.application;

import jakarta.persistence.criteria.Predicate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotQuery;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotView;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.quality.api.dto.response.DefectPageResponse;
import org.myweb.flowmat.domain.quality.api.dto.response.NonconformityPageResponse;
import org.myweb.flowmat.domain.quality.api.dto.response.QualityInspectionPageResponse;
import org.myweb.flowmat.domain.quality.domain.entity.DefectLog;
import org.myweb.flowmat.domain.quality.domain.entity.Nonconformity;
import org.myweb.flowmat.domain.quality.domain.entity.QualityInspection;
import org.myweb.flowmat.domain.quality.repository.DefectLogRepository;
import org.myweb.flowmat.domain.quality.repository.NonconformityRepository;
import org.myweb.flowmat.domain.quality.repository.QualityInspectionRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.myweb.flowmat.global.util.InBatches;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Nonconformities, inspections and defects a page at a time, newest first (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class QualitySearchService {

    private static final List<String> STATUSES = List.of("open", "closed", "cancelled");
    /** More ids than this are not sent in one statement; the text says too little then. */
    private static final int MAX_IDS = 10_000;

    private final NonconformityRepository nonconformities;
    private final QualityInspectionRepository inspections;
    private final DefectLogRepository defects;
    private final NonconformityService nonconformityService;
    private final QualityServiceImpl qualityService;
    private final CatalogQuery catalog;
    private final LotQuery lots;
    private final ProjectAccess access;

    /** @param text in the number, the title, the LOT number, or the item's code or name, ignoring case */
    public NonconformityPageResponse searchNonconformities(String projectId, String status, String text, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String wanted = trimToNull(status);
        if (wanted != null && !STATUSES.contains(wanted)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "status is one of " + String.join(", ", STATUSES) + ".");
        }
        String needle = trimToNull(text);
        StorableText.require(needle, "q");
        Set<String> namedItems = needle == null ? Set.of() : few(catalog.findItemIdsByText(project, needle));
        List<String> namedLots = needle == null ? List.of() : few(InBatches.of(nonconformities.findLotIds(project), batch -> lots.findLots(batch).values())
            .stream().filter(lot -> lot.lotNo().toLowerCase(Locale.ROOT).contains(needle.toLowerCase(Locale.ROOT))).map(LotView::lotId).toList());
        Specification<Nonconformity> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            if (wanted != null) {
                where.add(cb.equal(root.get("status"), wanted));
            }
            if (needle != null) {
                List<Predicate> any = new ArrayList<>();
                any.add(ListPredicates.contains(cb, root, needle, "ncrNo", "title"));
                if (!namedItems.isEmpty()) {
                    any.add(root.get("itemId").in(namedItems));
                }
                if (!namedLots.isEmpty()) {
                    any.add(root.get("lotId").in(namedLots));
                }
                where.add(cb.or(any.toArray(Predicate[]::new)));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "raisedAt", "nonconformityId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        KeysetCursor.Page<Nonconformity> page = KeysetCursor.page(
            nonconformities.findBy(spec, found -> found.sortBy(newestFirst("raisedAt", "nonconformityId")).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getRaisedAt(), one.getNonconformityId()));
        return new NonconformityPageResponse(nonconformityService.responses(page.rows()), page.nextCursor());
    }

    /** @param from made at this time or after it */
    public QualityInspectionPageResponse searchInspections(String projectId, OffsetDateTime from, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        Specification<QualityInspection> spec = since(project, "inspectedAt", "inspectionId", from, KeysetCursor.decode(cursor));
        KeysetCursor.Page<QualityInspection> page = KeysetCursor.page(
            inspections.findBy(spec, found -> found.sortBy(newestFirst("inspectedAt", "inspectionId")).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getInspectedAt(), one.getInspectionId()));
        return new QualityInspectionPageResponse(qualityService.inspectionResponses(page.rows()), page.nextCursor());
    }

    /** Open and resolved. @param from logged at this time or after it */
    public DefectPageResponse searchDefects(String projectId, OffsetDateTime from, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        Specification<DefectLog> spec = since(project, "loggedAt", "defectLogId", from, KeysetCursor.decode(cursor));
        KeysetCursor.Page<DefectLog> page = KeysetCursor.page(
            defects.findBy(spec, found -> found.sortBy(newestFirst("loggedAt", "defectLogId")).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getLoggedAt(), one.getDefectLogId()));
        return new DefectPageResponse(qualityService.defectResponses(page.rows()), page.nextCursor());
    }

    private static <T> Specification<T> since(String project, String time, String id, OffsetDateTime from, KeysetCursor after) {
        Specification<T> made = QualityPeriod.within(project, time, from, null);
        return after == null ? made : made.and((root, query, cb) -> ListPredicates.after(cb, root, time, id, after));
    }

    private static Sort newestFirst(String time, String id) {
        return Sort.by(Sort.Order.desc(time), Sort.Order.desc(id));
    }

    private static <T extends Collection<String>> T few(T ids) {
        if (ids.size() > MAX_IDS) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Too many items or LOTs match; type more of the name.");
        }
        return ids;
    }

    private String readable(String projectId) {
        String project = trimToNull(projectId);
        if (project == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        access.requireProjectReadAccess(project);
        return project;
    }

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
