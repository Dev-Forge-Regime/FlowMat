package org.myweb.flowmat.domain.quality.application;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.quality.api.dto.response.NonconformityDefectLinkResponse;
import org.myweb.flowmat.domain.quality.domain.entity.DefectLog;
import org.myweb.flowmat.domain.quality.domain.entity.Nonconformity;
import org.myweb.flowmat.domain.quality.domain.entity.NonconformityDefect;
import org.myweb.flowmat.domain.quality.repository.DefectLogRepository;
import org.myweb.flowmat.domain.quality.repository.NonconformityDefectRepository;
import org.myweb.flowmat.domain.quality.repository.NonconformityRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.paging.ListPredicates;
import org.myweb.flowmat.global.util.InBatches;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Which nonconformity holds each of a project's defects (docs/domain/nonconformity.md), so the defect list of a run or a
 * LOT can show the NCR number and offer only the defects that are free to gather. Cancelling a nonconformity lets its
 * defects go (N9), so only open and closed ones appear.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class NonconformityDefectLinkService {

    private final NonconformityRepository nonconformityRepository;
    private final NonconformityDefectRepository nonconformityDefectRepository;
    private final DefectLogRepository defectLogRepository;
    private final ProjectAccess projectAccessService;

    /** Of the whole project, or only of the defects of one production run or LOT. */
    public List<NonconformityDefectLinkResponse> links(String projectId, String productionRunId, String lotId) {
        if (projectId == null || projectId.isBlank()) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        projectAccessService.requireProjectReadAccess(projectId);
        String run = trimToNull(productionRunId);
        String lot = trimToNull(lotId);
        return run == null && lot == null
            ? links(nonconformityRepository.findAllByProjectIdOrderByRaisedAtDesc(projectId),
                held -> InBatches.of(held.keySet(), nonconformityDefectRepository::findAllByNonconformityIdIn))
            : linksOfDefects(projectId, run, lot);
    }

    private List<NonconformityDefectLinkResponse> linksOfDefects(String projectId, String run, String lot) {
        Map<String, String> wanted = new LinkedHashMap<>();
        wanted.put("projectId", projectId);
        wanted.put("productionRunId", run);
        wanted.put("lotId", lot);
        List<String> defects = defectLogRepository.findAll((root, query, cb) -> ListPredicates.equal(cb, root, wanted)).stream()
            .map(DefectLog::getDefectLogId).toList();
        List<NonconformityDefect> links = InBatches.of(defects, nonconformityDefectRepository::findAllByDefectLogIdIn);
        return links(InBatches.of(links.stream().map(NonconformityDefect::getNonconformityId).distinct().toList(), nonconformityRepository::findAllById)
            .stream().filter(ncr -> projectId.equals(ncr.getProjectId())).toList(), held -> links);
    }

    private static List<NonconformityDefectLinkResponse> links(List<Nonconformity> ncrs,
                                                                Function<Map<String, Nonconformity>, List<NonconformityDefect>> linksOf) {
        Map<String, Nonconformity> held = ncrs.stream().collect(Collectors.toMap(Nonconformity::getNonconformityId, Function.identity()));
        return linksOf.apply(held).stream()
            .filter(link -> held.containsKey(link.getNonconformityId()))
            .map(link -> {
                Nonconformity nonconformity = held.get(link.getNonconformityId());
                return new NonconformityDefectLinkResponse(link.getDefectLogId(), nonconformity.getNonconformityId(),
                    nonconformity.getNcrNo(), nonconformity.getStatus());
            })
            .sorted(Comparator.comparing(NonconformityDefectLinkResponse::defectLogId))
            .toList();
    }

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
