package org.myweb.flowmat.domain.crm.application;

import jakarta.persistence.criteria.Predicate;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.crm.api.dto.response.OpportunityPageResponse;
import org.myweb.flowmat.domain.crm.api.dto.response.OpportunityStageTotals;
import org.myweb.flowmat.domain.crm.domain.entity.Opportunity;
import org.myweb.flowmat.domain.crm.repository.OpportunityRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.KeysetCursor;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Opportunities a page at a time, newest first, and what each stage adds up to (docs/architecture/adr/ADR-103-list-paging.md). */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class OpportunitySearchService {

    /** More partner ids than this are not sent in one statement; the text says too little then. */
    private static final int MAX_PARTNERS = 10_000;
    private static final Sort NEWEST_FIRST = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("opportunityId"));

    private final OpportunityRepository opportunities;
    private final CrmService crm;
    private final ProjectAccess access;

    /** @param text in the number, the title or the partner's name, ignoring case */
    public OpportunityPageResponse search(String projectId, String stage, String text, Integer limit, String cursor) {
        String project = readable(projectId);
        int size = KeysetCursor.limit(limit);
        KeysetCursor after = KeysetCursor.decode(cursor);
        String wanted = trimToNull(stage);
        if (wanted != null && !CrmService.STAGES.contains(wanted)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "stage is one of " + String.join(", ", CrmService.STAGES) + ".");
        }
        String needle = trimToNull(text);
        StorableText.require(needle, "q");
        List<String> partners = needle == null ? List.of() : crm.partnerNames(project).entrySet().stream()
            .filter(one -> one.getValue().toLowerCase(Locale.ROOT).contains(needle.toLowerCase(Locale.ROOT))).map(Map.Entry::getKey).toList();
        if (partners.size() > MAX_PARTNERS) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Too many partners match; type more of the name.");
        }
        Specification<Opportunity> spec = (root, query, cb) -> {
            List<Predicate> where = new ArrayList<>();
            where.add(cb.equal(root.get("projectId"), project));
            if (wanted != null) {
                where.add(cb.equal(root.get("stage"), wanted));
            }
            if (needle != null) {
                Predicate named = ListPredicates.contains(cb, root, needle, "opportunityNumber", "title");
                where.add(partners.isEmpty() ? named : cb.or(named, root.get("partnerId").in(partners)));
            }
            if (after != null) {
                where.add(ListPredicates.after(cb, root, "createdAt", "opportunityId", after));
            }
            return cb.and(where.toArray(Predicate[]::new));
        };
        KeysetCursor.Page<Opportunity> page = KeysetCursor.page(
            opportunities.findBy(spec, found -> found.sortBy(NEWEST_FIRST).limit(size + 1).all()),
            size, one -> new KeysetCursor(one.getCreatedAt(), one.getOpportunityId()));
        return new OpportunityPageResponse(crm.responses(project, page.rows()), page.nextCursor());
    }

    /** Every stage in the order deals go through them, those with nothing at them too. */
    public List<OpportunityStageTotals> totals(String projectId) {
        Map<String, OpportunityStageTotals> found = opportunities.sumByStage(readable(projectId)).stream()
            .map(one -> new OpportunityStageTotals(one.getStage(), one.getCount(), one.getAmount(), one.getWeighted(), one.getUnjudged()))
            .collect(Collectors.toMap(OpportunityStageTotals::stage, one -> one));
        return CrmService.STAGES.stream()
            .map(stage -> found.getOrDefault(stage, new OpportunityStageTotals(stage, 0, BigDecimal.ZERO, BigDecimal.ZERO, 0))).toList();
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
