package org.myweb.flowmat.domain.purchasing.application;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ExtraCostQuery;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrderLine;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseReceipt;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCostShareRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReceiptRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
class ExtraCostQueryImpl implements ExtraCostQuery {
    private final PurchaseCostShareRepository shares;
    private final PurchaseReceiptRepository receipts;
    private final PurchaseOrderLineRepository lines;

    @Override
    public ExtraCosts costs(String projectId) {
        Map<String, BigDecimal> borne = shares.findBorne(projectId).stream()
            .collect(Collectors.toMap(PurchaseCostShareRepository.Borne::getReceiptId, PurchaseCostShareRepository.Borne::getAmount));
        if (borne.isEmpty()) {
            return new ExtraCosts(Map.of(), Set.of());
        }
        Map<String, PerLot> byLot = new HashMap<>();
        Set<String> linesWithoutLot = new HashSet<>();
        for (PurchaseReceipt receipt : receipts.findAllOfProject(projectId)) {
            BigDecimal amount = borne.getOrDefault(receipt.getReceiptId(), BigDecimal.ZERO);
            if (receipt.getLotNo() != null) {
                // A LOT received in parts is one LOT on the shelf, so all of it bears what any part was charged.
                byLot.merge(ExtraCosts.lotKey(receipt.getLotNo()), new PerLot(amount, receipt.getQuantity()),
                    (one, other) -> new PerLot(one.amount().add(other.amount()), one.received().add(other.received())));
            } else if (amount.signum() > 0) {
                linesWithoutLot.add(receipt.getLineId());
            }
        }
        byLot.values().removeIf(lot -> lot.amount().signum() == 0);
        return new ExtraCosts(byLot, linesWithoutLot.isEmpty() ? Set.of()
            : lines.findAllById(linesWithoutLot).stream().map(PurchaseOrderLine::getItemId).collect(Collectors.toSet()));
    }
}
