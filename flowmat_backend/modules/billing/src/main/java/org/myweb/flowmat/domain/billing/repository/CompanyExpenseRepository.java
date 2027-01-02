package org.myweb.flowmat.domain.billing.repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.myweb.flowmat.domain.billing.domain.entity.CompanyExpense;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface CompanyExpenseRepository extends JpaRepository<CompanyExpense, String> {
    List<CompanyExpense> findAllByProjectIdAndSpentOnBetween(String projectId, LocalDate from, LocalDate to);

    List<CompanyExpense> findAllByProjectIdAndStatusAndSpentOnLessThanEqual(String projectId, String status, LocalDate until);

    /** The live ones written for a plan, for its months from a day on. */
    List<CompanyExpense> findAllByProjectIdAndStatusAndPlanMonthGreaterThanEqual(String projectId, String status, LocalDate from);

    Optional<CompanyExpense> findByExpensePlanIdAndPlanMonthAndStatus(String expensePlanId, LocalDate planMonth, String status);

    Optional<CompanyExpense> findByProjectIdAndRequestId(String projectId, String requestId);

    long countByProjectId(String projectId);

    @Query("select e.projectId from CompanyExpense e where e.expenseId = :id")
    Optional<String> projectOf(@Param("id") String expenseId);
}
