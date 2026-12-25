package org.myweb.flowmat.domain.billing.application;

import java.time.LocalDate;
import org.myweb.flowmat.domain.billing.api.dto.response.PurchaseCandidateResponse;
import org.myweb.flowmat.domain.purchasing.application.publicapi.ReceiptView;

/** A receipt as the purchase invoice screens show it. */
final class Candidates {
    private Candidates() {
    }

    static PurchaseCandidateResponse of(ReceiptView one, LocalDate receivedOn, String closedReason) {
        return new PurchaseCandidateResponse(one.receiptId(), one.purchaseOrderId(), one.orderNumber(), one.lineNo(), one.itemCode(),
            one.itemName(), one.unitCode(), one.quantity(), one.unitPrice(),
            one.unitPrice() == null ? null : InvoiceAmounts.lineSupply(one.quantity(), one.unitPrice()), one.lotNo(), receivedOn,
            one.returnedOnLine(), one.replacementOnLine(), closedReason);
    }
}
