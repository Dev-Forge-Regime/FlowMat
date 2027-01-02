package org.myweb.flowmat.domain.inventory.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotReleaseCommand;
import org.myweb.flowmat.domain.inventory.repository.LotMasterRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ErpMoves;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class LotReleaseCommandImpl implements LotReleaseCommand {

    private final InventoryCommandService inventoryCommandService;
    private final LotMasterRepository lots;
    private final ErpMoves erpMoves;

    /** Asked by quality, which has not passed the ERP's check (docs/architecture/adr/ADR-124-erp-moved-mark.md decision 2). */
    @Override
    @Transactional
    public String releaseAfterReceiptChecks(String lotId, String actorUserId) {
        lots.findProjectIdOf(lotId).ifPresent(erpMoves::requireErpHere);
        return inventoryCommandService.releaseInspection(lotId, actorUserId);
    }
}
