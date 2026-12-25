package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.catalog.application.publicapi.CatalogQuery;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.purchasing.application.PurchaseCreditQueryImpl;
import org.myweb.flowmat.domain.purchasing.application.PurchaseReceiptQueryImpl;
import org.myweb.flowmat.domain.purchasing.application.PurchaseSupplyQueryImpl;
import org.myweb.flowmat.domain.purchasing.domain.entity.PurchaseOrder;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCreditChangeRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseCreditRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderLineRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseOrderRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReceiptRepository;
import org.myweb.flowmat.domain.purchasing.repository.PurchaseReturnRepository;

/** Many receipt ids are asked for a batch at a time, under what one statement takes (ADR-101). */
class PurchaseReceiptBatchTest {
    @Test
    void manyIdsAreAskedForInBatches() {
        PurchaseReceiptRepository receipts = mock(PurchaseReceiptRepository.class);
        List<Integer> asked = new ArrayList<>();
        when(receipts.findAllById(any())).thenAnswer(call -> {
            List<?> ids = call.getArgument(0);
            asked.add(ids.size());
            return List.of();
        });
        PurchaseReceiptQueryImpl query = new PurchaseReceiptQueryImpl(mock(PurchaseOrderRepository.class),
            mock(PurchaseOrderLineRepository.class), receipts, mock(PurchaseReturnRepository.class), mock(CatalogQuery.class),
            mock(ProjectAccess.class), mock(PurchaseCreditRepository.class), mock(PurchaseCreditChangeRepository.class));

        query.find("project", IntStream.range(0, 2500).mapToObj(at -> "receipt-" + at).toList());

        assertEquals(List.of(1000, 1000, 500), asked);
    }

    @Test
    void aSuppliersManyOrdersAreAskedForInBatches() {
        PurchaseOrderRepository orders = mock(PurchaseOrderRepository.class);
        PurchaseReceiptRepository receipts = mock(PurchaseReceiptRepository.class);
        when(orders.findOfSupplier("project", "mill")).thenReturn(IntStream.range(0, 2500).mapToObj(at -> {
            PurchaseOrder order = new PurchaseOrder();
            order.setPurchaseOrderId("order-" + at);
            return order;
        }).toList());
        List<Integer> asked = new ArrayList<>();
        when(receipts.findAllByPurchaseOrderIdInOrderByReceivedAtAscReceiptIdAsc(any())).thenAnswer(call -> {
            List<?> ids = call.getArgument(0);
            asked.add(ids.size());
            return List.of();
        });
        PurchaseReceiptQueryImpl query = new PurchaseReceiptQueryImpl(orders, mock(PurchaseOrderLineRepository.class), receipts,
            mock(PurchaseReturnRepository.class), mock(CatalogQuery.class), mock(ProjectAccess.class), mock(PurchaseCreditRepository.class), mock(PurchaseCreditChangeRepository.class));

        query.receivedFrom("project", "mill", "Mill Co");

        assertEquals(List.of(1000, 1000, 500), asked);
    }

    @Test
    void openOrdersAndASuppliersCreditsAreAskedForInBatchesToo() {
        PurchaseOrderRepository orders = mock(PurchaseOrderRepository.class);
        PurchaseOrderLineRepository lines = mock(PurchaseOrderLineRepository.class);
        PurchaseCreditRepository credits = mock(PurchaseCreditRepository.class);
        List<PurchaseOrder> many = IntStream.range(0, 2500).mapToObj(at -> {
            PurchaseOrder order = new PurchaseOrder();
            order.setPurchaseOrderId("order-" + at);
            order.setSupplierId("mill");
            return order;
        }).toList();
        when(orders.findAllByProjectIdAndStatus(any(), any())).thenReturn(many);
        when(orders.findAllByProjectIdOrderByCreatedAtDescPurchaseOrderIdDesc("project")).thenReturn(many);
        List<Integer> askedLines = new ArrayList<>();
        when(lines.findAllByPurchaseOrderIdInOrderByLineNoAsc(any())).thenAnswer(call -> {
            List<?> ids = call.getArgument(0);
            askedLines.add(ids.size());
            return List.of();
        });
        List<Integer> askedCredits = new ArrayList<>();
        when(credits.findAllByPurchaseOrderIdIn(any())).thenAnswer(call -> {
            List<?> ids = call.getArgument(0);
            askedCredits.add(ids.size());
            return List.of();
        });

        new PurchaseSupplyQueryImpl(orders, lines).onOrder("project");
        new PurchaseCreditQueryImpl(orders, lines, mock(PurchaseReturnRepository.class), credits,
            mock(PurchaseCreditChangeRepository.class)).creditsFrom("project", "mill", "Mill Co");

        assertEquals(List.of(1000, 1000, 500), askedLines);
        assertEquals(List.of(1000, 1000, 500), askedCredits);
    }
}
