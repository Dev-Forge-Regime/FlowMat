package org.myweb.flowmat.domain.inventory.application;

import java.util.Optional;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockMovementCommand;
import org.myweb.flowmat.domain.inventory.repository.InventoryRepository;
import org.myweb.flowmat.domain.inventory.repository.InventoryTransactionRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ErpMoves;
import org.springframework.context.annotation.Primary;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The stock commands other contexts are given: refuses where the project's ERP has moved, then hands over to the ledger writer
 * ({@link InventoryCommandService}), which stays as it is (docs/architecture/adr/ADR-124-erp-moved-mark.md decision 2). Only a caller
 * outside the ERP, such as a production run, has not passed the check yet; for it the project is read first, by key alone.
 */
@Service
@Primary
@RequiredArgsConstructor
class StockMovementGate implements StockMovementCommand {
    private final InventoryCommandService ledger;
    private final InventoryRepository inventories;
    private final InventoryTransactionRepository movements;
    private final ErpMoves erpMoves;

    @Override
    @Transactional
    public void apply(StockMovement movement) {
        requireErpHere(() -> inventories.findProjectIdOf(movement.inventoryId()));
        ledger.apply(movement);
    }

    @Override
    @Transactional
    public int reverseMovementsOf(String referenceType, String referenceId, String reason, String actorUserId) {
        requireErpHere(() -> movements.findProjectIdsOfReference(referenceType, referenceId).stream().findFirst());
        return ledger.reverseMovementsOf(referenceType, referenceId, reason, actorUserId);
    }

    /** A record that is not there is left to the ledger writer, which says so. */
    private void requireErpHere(Supplier<Optional<String>> projectId) {
        if (!erpMoves.checkedInThisTransaction()) {
            projectId.get().ifPresent(erpMoves::requireErpHere);
        }
    }
}
