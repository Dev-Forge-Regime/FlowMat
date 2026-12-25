package org.myweb.flowmat.domain.inventory.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.inventory.api.dto.response.LotResponse;
import org.myweb.flowmat.domain.inventory.domain.entity.LotMaster;
import org.myweb.flowmat.domain.inventory.repository.InventoryRepository;
import org.myweb.flowmat.domain.inventory.repository.LotMasterRepository;
import org.myweb.flowmat.domain.inventory.repository.LotStatusEventRepository;
import org.myweb.flowmat.domain.inventory.repository.LotTraceRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.id.IdGenerator;

class LotServiceImplTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 12, 25);

    private final LotMasterRepository lots = mock(LotMasterRepository.class);
    private final InventoryRepository stock = mock(InventoryRepository.class);
    private final ProjectCalendarQuery calendar = mock(ProjectCalendarQuery.class);
    private final LotServiceImpl service = new LotServiceImpl(lots, mock(LotTraceRepository.class), stock, mock(ProjectAccess.class), calendar,
        mock(InventoryCatalogReferences.class), mock(InventoryCommandService.class), mock(IdGenerator.class),
        mock(LotStatusEventRepository.class));

    @Test
    void theListAsksForTheProjectsTodayOnceHoweverManyLots() {
        when(calendar.today("prj")).thenReturn(TODAY);
        when(lots.findAllByProjectIdOrderByCreatedAtDesc("prj")).thenReturn(List.of(lot("past", TODAY.minusDays(1)), lot("last-day", TODAY),
            lot("no-date", null)));
        when(stock.findAllByLotIdInAndDeletedYn(any(), eq("N"))).thenReturn(List.of());

        assertThat(service.listLots(" prj ", null)).extracting(LotResponse::lotId, LotResponse::expired).containsExactly(
            org.assertj.core.groups.Tuple.tuple("past", true), org.assertj.core.groups.Tuple.tuple("last-day", false),
            org.assertj.core.groups.Tuple.tuple("no-date", false));
        verify(calendar, times(1)).today("prj");
    }

    private static LotMaster lot(String id, LocalDate expiry) {
        LotMaster lot = new LotMaster();
        lot.setLotId(id);
        lot.setProjectId("prj");
        lot.setItemId("item");
        lot.setLotNo(id);
        lot.setLotStatus("active");
        lot.setExpiryDate(expiry);
        return lot;
    }
}
