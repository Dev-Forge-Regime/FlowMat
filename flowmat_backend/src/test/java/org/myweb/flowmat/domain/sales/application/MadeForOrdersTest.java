package org.myweb.flowmat.domain.sales.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.sales.application.publicapi.MadeUnitCostSource;
import org.myweb.flowmat.domain.sales.application.publicapi.OrderProduction;
import org.myweb.flowmat.domain.sales.application.publicapi.WorkOrderStockSource;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

/** Sales with no module that makes things, as when ERP runs alone. */
class MadeForOrdersTest {

    private final StaticListableBeanFactory none = new StaticListableBeanFactory();
    private final MadeForOrders alone = new MadeForOrders(none.getBeanProvider(OrderProduction.class),
        none.getBeanProvider(MadeUnitCostSource.class), none.getBeanProvider(WorkOrderStockSource.class));

    @Test
    void nothingIsMadeForAnyLine() {
        assertThat(alone.findByOrderLines("p", List.of("line"))).isEmpty();
        assertThat(alone.findOutputs("p", List.of("work-order"))).isEmpty();
        assertThat(alone.unitCosts("p", List.of("run"))).isEmpty();
        assertThat(alone.itemWork("p", "item", LocalDate.of(2041, 3, 1))).isEqualTo(WorkOrderStockSource.ItemWork.NONE);
    }

    @Test
    void aChosenWorkOrderIsRefused() {
        assertThatThrownBy(() -> alone.cancelForOrderLines("p", List.of("line"), List.of("work-order")))
            .isInstanceOfSatisfying(BusinessException.class, refused -> assertThat(refused.getErrorCode()).isEqualTo(ErrorCode.BAD_REQUEST));
    }
}
