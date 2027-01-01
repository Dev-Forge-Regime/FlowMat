package org.myweb.flowmat.domain.equipment.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.equipment.api.dto.response.EquipmentSetupPreviewResponse;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogItemView;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.equipment.domain.entity.Equipment;
import org.myweb.flowmat.domain.equipment.repository.EquipmentChangeoverRepository;
import org.myweb.flowmat.domain.equipment.repository.EquipmentRepository;
import org.myweb.flowmat.domain.equipment.repository.EquipmentSetupChangeoverRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class EquipmentSetupPreviewService {
    private final EquipmentRepository equipment;
    private final CatalogQuery items;
    private final EquipmentChangeoverService changeovers;
    private final EquipmentChangeoverRepository itemRules;
    private final EquipmentSetupChangeoverRepository attributeRules;
    private final ProjectAccess access;

    /** Match and explanation must read the same committed snapshot, even if a rule is edited meanwhile. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public EquipmentSetupPreviewResponse preview(String equipmentId, String fromItemId, String toItemId) {
        Equipment found = equipment.findByEquipmentIdAndDeletedYn(equipmentId, "N")
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectReadAccess(found.getProjectId());
        CatalogItemView from = item(found, fromItemId, "fromItemId");
        CatalogItemView to = item(found, toItemId, "toItemId");
        var match = changeovers.changeover(equipmentId, from.itemId(), to.itemId());
        if (match.isEmpty()) {
            return new EquipmentSetupPreviewResponse(equipmentId, from.itemId(), to.itemId(), 0, "NONE", null);
        }
        String id = match.get().changeoverId();
        String type;
        if (attributeRules.findById(id).filter(rule -> "N".equals(rule.getDeletedYn()) && equipmentId.equals(rule.getEquipmentId())).isPresent()) {
            type = "ATTRIBUTE_RULE";
        } else {
            var rule = itemRules.findByChangeoverIdAndDeletedYn(id, "N")
                .filter(one -> equipmentId.equals(one.getEquipmentId()))
                .orElseThrow(() -> new BusinessException(ErrorCode.CONFLICT, "The selected changeover changed; reload the preview."));
            if (rule.getFromItemId() != null && rule.getToItemId() != null) type = "EXACT_ITEM_PAIR";
            else if (rule.getFromItemId() != null) type = "FROM_ITEM";
            else if (rule.getToItemId() != null) type = "TO_ITEM";
            else type = "DEFAULT";
        }
        return new EquipmentSetupPreviewResponse(equipmentId, from.itemId(), to.itemId(), match.get().minutes(), type, id);
    }

    private CatalogItemView item(Equipment found, String id, String field) {
        if (id == null || id.isBlank() || id.trim().length() > 50) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, field + " requires an item of this project.");
        }
        return items.findProjectItem(found.getProjectId(), id.trim())
            .orElseThrow(() -> new BusinessException(ErrorCode.BAD_REQUEST, field + " requires a live item of this project."));
    }
}
