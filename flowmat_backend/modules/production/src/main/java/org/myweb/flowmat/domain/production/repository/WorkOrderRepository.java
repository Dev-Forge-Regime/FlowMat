package org.myweb.flowmat.domain.production.repository;

import jakarta.persistence.LockModeType;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.production.api.dto.response.WorkOrderTotalsResponse;
import org.myweb.flowmat.domain.production.domain.entity.WorkOrder;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface WorkOrderRepository extends JpaRepository<WorkOrder, String>, JpaSpecificationExecutor<WorkOrder> {

    /** Serializes order changes, run starts and reservation mutations before their state is read. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select w from WorkOrder w where w.workOrderId = :id and w.deletedYn = 'N'")
    Optional<WorkOrder> findForUpdate(@Param("id") String workOrderId);

    List<WorkOrder> findAllByProjectIdAndDeletedYnOrderByCreatedAtDesc(String projectId, String deletedYn);

    Optional<WorkOrder> findByWorkOrderIdAndDeletedYn(String workOrderId, String deletedYn);

    boolean existsByWorkOrderNumber(String workOrderNumber);

    List<WorkOrder> findAllByEquipmentIdAndDeletedYn(String equipmentId, String deletedYn);

    List<WorkOrder> findAllByProjectIdAndDemandTypeAndDemandIdInAndDeletedYn(String projectId, String demandType,
        Collection<String> demandIds, String deletedYn);

    List<WorkOrder> findAllByProjectIdInAndDeletedYnAndPlannedEndAtLessThanEqual(Collection<String> projectIds, String deletedYn,
                                                                                OffsetDateTime until);

    List<WorkOrder> findAllByProjectIdAndDeletedYnAndWorkOrderStatusNotIn(String projectId, String deletedYn, Collection<String> statuses, Sort sort);

    /** All of a project's orders counted in one read: open ones are in none of {@code closed}, late ones are open past their planned end. */
    @Query("""
        select new org.myweb.flowmat.domain.production.api.dto.response.WorkOrderTotalsResponse(count(w),
            count(case when w.workOrderStatus not in :closed then 1 end),
            count(case when w.workOrderStatus = :running then 1 end),
            count(case when w.workOrderStatus not in :closed and w.plannedEndAt < :now then 1 end))
        from WorkOrder w where w.projectId = :projectId and w.deletedYn = 'N'
        """)
    WorkOrderTotalsResponse countOrders(@Param("projectId") String projectId, @Param("closed") Collection<String> closed,
                                        @Param("running") String running, @Param("now") OffsetDateTime now);

    /** The numbers of the orders a workflow's runs were started against; only the number, as there may be many. */
    @Query("""
        select w.workOrderId as workOrderId, w.workOrderNumber as workOrderNumber from WorkOrder w
        where w.workOrderId in (select r.workOrderId from ProductionRun r where r.workflowId = :workflowId and r.deletedYn = 'N')
        """)
    List<OrderNumber> findNumbersOfRuns(@Param("workflowId") String workflowId);

    interface OrderNumber {
        String getWorkOrderId();

        String getWorkOrderNumber();
    }
}
