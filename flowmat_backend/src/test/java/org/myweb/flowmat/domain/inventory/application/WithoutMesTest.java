package org.myweb.flowmat.domain.inventory.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.inventory.application.publicapi.LotReceiptChecks;
import org.myweb.flowmat.domain.inventory.application.publicapi.PickWorkOrders;
import org.myweb.flowmat.domain.inventory.application.publicapi.WorkOrderAllocations;
import org.myweb.flowmat.global.exception.BusinessException;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/** Inventory with no production or quality module, and with one. */
class WithoutMesTest {

    private final ApplicationContextRunner inventory = new ApplicationContextRunner().withUserConfiguration(WithoutMes.class);

    @Test
    void aloneThereAreNoWorkOrdersAndNoReceiptChecks() {
        inventory.run(context -> {
            assertThat(context.getBean(PickWorkOrders.class).findProjectWorkOrder("p", "w")).isEmpty();
            assertThat(context.getBean(PickWorkOrders.class).findWorkOrders(List.of("w"))).isEmpty();
            assertThat(context.getBean(LotReceiptChecks.class).checkedItems("p")).isEmpty();
            assertThat(context.getBean(LotReceiptChecks.class).open(Map.of("lot", "item"))).isEmpty();
            assertThatThrownBy(() -> context.getBean(WorkOrderAllocations.class).lock("p", "w", "a")).isInstanceOf(BusinessException.class);
        });
    }

    @Test
    void theModulesOwnAnswerIsUsed() {
        PickWorkOrders production = mock(PickWorkOrders.class);
        WorkOrderAllocations allocations = mock(WorkOrderAllocations.class);
        LotReceiptChecks quality = mock(LotReceiptChecks.class);
        inventory.withBean("production", PickWorkOrders.class, () -> production)
            .withBean("allocations", WorkOrderAllocations.class, () -> allocations)
            .withBean("quality", LotReceiptChecks.class, () -> quality)
            .run(context -> {
                assertThat(context.getBean(PickWorkOrders.class)).isSameAs(production);
                assertThat(context.getBean(WorkOrderAllocations.class)).isSameAs(allocations);
                assertThat(context.getBean(LotReceiptChecks.class)).isSameAs(quality);
            });
    }
}
