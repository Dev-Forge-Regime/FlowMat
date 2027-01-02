package org.myweb.flowmat.domain.billing.repository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.CompanyExpense;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/** Money that moved, from every document that moves it (docs/architecture/adr/ADR-122-company-expenses.md decision 5). */
public interface CashBookRepository extends Repository<CompanyExpense, String> {

    /** By day, then as written. An offset settles without money and a cancelled document moved none, so neither is here. */
    @Query(value = """
        select m.day as "day", m.kind as "kind", m.number as "number", m.who as "who", m.category as "category", m.method as "method",
            m.money_in as "moneyIn", m.money_out as "moneyOut"
        from (
            select received_on as day, 'payment' as kind, payment_number as number, partner_name as who, cast(null as varchar) as category, method, amount as money_in, 0 as money_out, created_at
            from customer_payment where project_id = :projectId and status = 'recorded' and received_on between :from and :to
            union all
            select refunded_on as day, 'refund' as kind, refund_number as number, partner_name as who, cast(null as varchar) as category, method, 0 as money_in, amount as money_out, created_at
            from customer_refund where project_id = :projectId and status = 'issued' and refunded_on between :from and :to
            union all
            select paid_on as day, 'supplier_payment' as kind, payment_number as number, partner_name as who, cast(null as varchar) as category, method, 0 as money_in, amount as money_out, created_at
            from supplier_payment where project_id = :projectId and status = 'recorded' and method <> 'offset' and paid_on between :from and :to
            union all
            select refunded_on as day, 'supplier_refund' as kind, refund_number as number, partner_name as who, cast(null as varchar) as category, method, amount as money_in, 0 as money_out, created_at
            from supplier_refund where project_id = :projectId and status = 'recorded' and refunded_on between :from and :to
            union all
            select spent_on as day, 'expense' as kind, expense_number as number, payee as who, cast(category as varchar) as category, method, 0 as money_in, amount as money_out, created_at
            from company_expense where project_id = :projectId and status = 'recorded' and spent_on between :from and :to) m
        order by m.day, m.created_at, m.number
        """, nativeQuery = true)
    List<Moved> moved(@Param("projectId") String projectId, @Param("from") LocalDate from, @Param("to") LocalDate to);

    interface Moved {
        LocalDate getDay();
        String getKind();
        String getNumber();
        String getWho();
        String getCategory();
        String getMethod();
        BigDecimal getMoneyIn();
        BigDecimal getMoneyOut();
    }
}
