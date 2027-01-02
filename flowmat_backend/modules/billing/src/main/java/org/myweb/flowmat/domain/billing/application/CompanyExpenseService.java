package org.myweb.flowmat.domain.billing.application;

import static org.myweb.flowmat.domain.billing.application.Fields.bad;
import static org.myweb.flowmat.domain.billing.application.Fields.conflict;
import static org.myweb.flowmat.domain.billing.application.Fields.now;
import static org.myweb.flowmat.domain.billing.application.Fields.required;
import static org.myweb.flowmat.domain.billing.application.Fields.text;

import java.math.BigDecimal;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.request.CompanyExpenseRequest;
import org.myweb.flowmat.domain.billing.api.dto.request.ExpensePlanRequest;
import org.myweb.flowmat.domain.billing.api.dto.response.CashBookResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.CompanyExpenseResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.ExpensePlanResponse;
import org.myweb.flowmat.domain.billing.domain.entity.CompanyExpense;
import org.myweb.flowmat.domain.billing.domain.entity.ExpensePlan;
import org.myweb.flowmat.domain.billing.repository.CashBookRepository;
import org.myweb.flowmat.domain.billing.repository.CashBookRepository.Moved;
import org.myweb.flowmat.domain.billing.repository.CompanyExpenseRepository;
import org.myweb.flowmat.domain.billing.repository.ExpensePlanRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Money spent without an invoice, what is expected to be spent every month, and the cash book
 * (docs/architecture/adr/ADR-122-company-expenses.md). Salaries may be among them, so only those who write in the project read them.
 * Every write holds the project's billing lock, as closing a month does.
 */
@Service
@RequiredArgsConstructor
public class CompanyExpenseService {
    private static final List<String> CATEGORIES = List.of("payroll", "insurance", "rent", "utilities", "telecom", "vehicle", "supplies",
        "meals", "tax", "fees", "interest", "other");
    private static final List<String> METHODS = List.of("bank_transfer", "cash", "card", "other");
    private static final int MAX_NAME = 100;
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;
    private static final int MAX_YEAR = 9999;

    private final CompanyExpenseRepository expenses;
    private final ExpensePlanRepository plans;
    private final PlannedExpenses planned;
    private final CashBookRepository book;
    private final ClosedMonths closedMonths;
    private final ProjectCalendarQuery calendar;
    private final ProjectAccess access;
    private final IdGenerator ids;

    /** Spent in the period, cancelled ones too, newest first. */
    @Transactional(readOnly = true)
    public List<CompanyExpenseResponse> list(String projectId, LocalDate from, LocalDate to) {
        String project = writable(projectId);
        checkPeriod(from, to);
        return expenses.findAllByProjectIdAndSpentOnBetween(project, from, to).stream()
            .sorted(Comparator.comparing(CompanyExpense::getSpentOn).thenComparing(CompanyExpense::getExpenseNumber, DocumentNumbers.ORDER).reversed())
            .map(CompanyExpenseService::response).toList();
    }

    /** Writes an expense once; the same request id answers it as it is. */
    @Transactional
    public CompanyExpenseResponse record(CompanyExpenseRequest request) {
        if (request == null) {
            throw bad("Send the expense.");
        }
        String project = writable(request.projectId());
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        if (request.spentOn() == null) {
            throw bad("spentOn is required.");
        }
        BigDecimal amount = won(request.amount());
        String planId = text(request.expensePlanId(), "expensePlanId", MAX_REQUEST_ID);
        YearMonth month = month(request.planMonth(), "planMonth");
        if ((planId == null) != (month == null)) {
            throw bad("Send the plan and its month together.");
        }
        plans.lockKey(BillingLock.of(project));
        CompanyExpense earlier = expenses.findByProjectIdAndRequestId(project, requestId).orElse(null);
        if (earlier != null) {
            if (earlier.getAmount().compareTo(amount) != 0 || !earlier.getSpentOn().equals(request.spentOn())
                || !Objects.equals(earlier.getExpensePlanId(), planId) || !Objects.equals(earlier.getPlanMonth(), first(month))) {
                throw conflict("This request id already wrote another expense.");
            }
            return response(earlier);
        }
        if (request.spentOn().getYear() < 1 || request.spentOn().isAfter(calendar.today(project))) {
            throw bad("spentOn cannot be after today; plan what is still to come.");
        }
        closedMonths.requireOpen(project, request.spentOn());
        if (planId != null) {
            ExpensePlan plan = plans.findById(planId).filter(one -> one.getProjectId().equals(project))
                .orElseThrow(() -> bad("Choose a plan of this project."));
            if (!PlannedExpenses.runs(plan, month)) {
                throw bad(plan.getPlanName() + " is not planned for " + month + ".");
            }
            expenses.findByExpensePlanIdAndPlanMonthAndStatus(planId, first(month), CompanyExpense.RECORDED).ifPresent(taken -> {
                throw conflict(plan.getPlanName() + " for " + month + " is already written as " + taken.getExpenseNumber() + ".");
            });
        }
        CompanyExpense expense = new CompanyExpense();
        expense.setExpenseId(ids.generate());
        expense.setProjectId(project);
        expense.setExpenseNumber(String.format(Locale.ROOT, "EX-%04d", expenses.countByProjectId(project) + 1));
        expense.setRequestId(requestId);
        expense.setStatus(CompanyExpense.RECORDED);
        expense.setSpentOn(request.spentOn());
        expense.setCategory(oneOf(request.category(), "category", CATEGORIES));
        expense.setAmount(amount);
        expense.setMethod(oneOf(request.method(), "method", METHODS));
        expense.setPayee(text(request.payee(), "payee", MAX_NAME));
        expense.setNote(text(request.note(), "note", MAX_NOTE));
        expense.setExpensePlanId(planId);
        expense.setPlanMonth(first(month));
        expense.setCreatedBy(access.requireCurrentUserId());
        expense.setCreatedAt(now());
        expenses.saveAndFlush(expense);
        return response(expense);
    }

    /** Cancels an expense, saying why; the month of its plan waits again. A repeat answers it as it is. */
    @Transactional
    public CompanyExpenseResponse cancel(String expenseId, String reasonGiven) {
        String project = expenses.projectOf(expenseId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(project);
        plans.lockKey(BillingLock.of(project));
        CompanyExpense expense = expenses.findById(expenseId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!expense.recorded()) {
            return response(expense);
        }
        closedMonths.requireOpen(project, expense.getSpentOn());
        String reason = text(reasonGiven, "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the expense is cancelled.");
        }
        expense.setStatus(CompanyExpense.CANCELLED);
        expense.setCancelledBy(access.requireCurrentUserId());
        expense.setCancelledAt(now());
        expense.setCancelReason(reason);
        expenses.saveAndFlush(expense);
        return response(expense);
    }

    /** Every plan by the day it is paid, with last month and this one when they wait to be written. */
    @Transactional(readOnly = true)
    public List<ExpensePlanResponse> plans(String projectId) {
        String project = writable(projectId);
        LocalDate today = calendar.today(project);
        Map<String, List<PlannedExpenses.Planned>> waiting = planned.unwritten(project, today, today);
        return plans.findAllByProjectId(project).stream()
            .sorted(Comparator.comparingInt(ExpensePlan::getDayOfMonth).thenComparing(ExpensePlan::getPlanName))
            .map(one -> response(one, waiting.getOrDefault(one.getExpensePlanId(), List.of()), today)).toList();
    }

    @Transactional
    public ExpensePlanResponse addPlan(ExpensePlanRequest request) {
        if (request == null) {
            throw bad("Send the plan.");
        }
        ExpensePlan plan = new ExpensePlan();
        plan.setExpensePlanId(ids.generate());
        plan.setProjectId(writable(request.projectId()));
        fill(plan, request);
        plan.setVersion(0);
        plan.setCreatedBy(access.requireCurrentUserId());
        plan.setCreatedAt(now());
        plans.saveAndFlush(plan);
        return response(plan);
    }

    /** Changes a plan whole, from the version the screen loaded. What is written already stays as it is. */
    @Transactional
    public ExpensePlanResponse changePlan(String expensePlanId, ExpensePlanRequest request) {
        String project = plans.projectOf(expensePlanId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(project);
        if (request == null || request.expectedVersion() == null) {
            throw bad("expectedVersion is required.");
        }
        plans.lockKey(BillingLock.of(project));
        ExpensePlan plan = plans.findById(expensePlanId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (plan.getVersion() != request.expectedVersion()) {
            throw conflict("The plan changed since it was opened; reload it and try again.");
        }
        fill(plan, request);
        plan.setVersion(plan.getVersion() + 1);
        plan.setUpdatedBy(access.requireCurrentUserId());
        plan.setUpdatedAt(now());
        plans.saveAndFlush(plan);
        return response(plan);
    }

    /** What came in and went out, day by day (decision 5). */
    @Transactional(readOnly = true)
    public CashBookResponse cashBook(String projectId, LocalDate from, LocalDate to) {
        String project = writable(projectId);
        checkPeriod(from, to);
        List<Moved> moved = book.moved(project, from, to);
        Map<String, BigDecimal[]> byMethod = new LinkedHashMap<>();
        moved.forEach(one -> {
            BigDecimal[] sum = byMethod.computeIfAbsent(one.getMethod(), method -> new BigDecimal[] {BigDecimal.ZERO, BigDecimal.ZERO});
            sum[0] = sum[0].add(one.getMoneyIn());
            sum[1] = sum[1].add(one.getMoneyOut());
        });
        return new CashBookResponse(from, to, moved.stream().map(Moved::getMoneyIn).reduce(BigDecimal.ZERO, BigDecimal::add),
            moved.stream().map(Moved::getMoneyOut).reduce(BigDecimal.ZERO, BigDecimal::add),
            byMethod.entrySet().stream().map(one -> new CashBookResponse.MethodTotal(one.getKey(), one.getValue()[0], one.getValue()[1]))
                .sorted(Comparator.comparing(CashBookResponse.MethodTotal::method)).toList(),
            moved.stream().map(one -> new CashBookResponse.Entry(one.getDay(), one.getKind(), one.getNumber(), one.getWho(), one.getCategory(),
                one.getMethod(), one.getMoneyIn(), one.getMoneyOut())).toList());
    }

    private void fill(ExpensePlan plan, ExpensePlanRequest request) {
        String name = text(required(request.planName(), "planName"), "planName", MAX_NAME);
        if (request.dayOfMonth() == null || request.dayOfMonth() < 1 || request.dayOfMonth() > 31) {
            throw bad("dayOfMonth is 1 to 31.");
        }
        YearMonth firstMonth = month(required(request.firstMonth(), "firstMonth"), "firstMonth");
        YearMonth lastMonth = month(request.lastMonth(), "lastMonth");
        if (lastMonth != null && lastMonth.isBefore(firstMonth)) {
            throw bad("lastMonth cannot be before firstMonth.");
        }
        plan.setPlanName(name);
        plan.setCategory(oneOf(request.category(), "category", CATEGORIES));
        plan.setAmount(won(request.amount()));
        plan.setDayOfMonth(request.dayOfMonth());
        plan.setMethod(oneOf(request.method(), "method", METHODS));
        plan.setPayee(text(request.payee(), "payee", MAX_NAME));
        plan.setFirstMonth(first(firstMonth));
        plan.setLastMonth(first(lastMonth));
    }

    private String writable(String projectId) {
        String project = required(projectId, "projectId");
        access.requireProjectWriteAccess(project);
        return project;
    }

    private static void checkPeriod(LocalDate from, LocalDate to) {
        if (from == null || to == null || from.getYear() < 1 || to.getYear() > MAX_YEAR || from.isAfter(to) || from.plusYears(1).isBefore(to)) {
            throw bad("Give a period of at most a year, from its first day to its last.");
        }
    }

    private static BigDecimal won(BigDecimal amount) {
        BigDecimal won = Allocations.won(amount);
        if (won == null) {
            throw bad("amount is whole won, more than 0.");
        }
        return won;
    }

    private static String oneOf(String value, String field, List<String> allowed) {
        String typed = required(value, field);
        if (!allowed.contains(typed)) {
            throw bad(field + " is one of " + String.join(", ", allowed) + ".");
        }
        return typed;
    }

    private static YearMonth month(String value, String field) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            YearMonth month = YearMonth.parse(value.trim());
            if (month.getYear() >= 1 && month.getYear() <= MAX_YEAR) {
                return month;
            }
        } catch (DateTimeException exception) {
            // Answered below.
        }
        throw bad(field + " is a month like 2041-09.");
    }

    private static LocalDate first(YearMonth month) {
        return month == null ? null : month.atDay(1);
    }

    private static String monthText(LocalDate firstDay) {
        return firstDay == null ? null : YearMonth.from(firstDay).toString();
    }

    private ExpensePlanResponse response(ExpensePlan plan) {
        LocalDate today = calendar.today(plan.getProjectId());
        return response(plan, planned.unwritten(plan.getProjectId(), today, today).getOrDefault(plan.getExpensePlanId(), List.of()), today);
    }

    private static ExpensePlanResponse response(ExpensePlan plan, List<PlannedExpenses.Planned> waiting, LocalDate today) {
        return new ExpensePlanResponse(plan.getExpensePlanId(), plan.getProjectId(), plan.getPlanName(), plan.getCategory(), plan.getAmount(),
            plan.getDayOfMonth(), plan.getMethod(), plan.getPayee(), monthText(plan.getFirstMonth()), monthText(plan.getLastMonth()), plan.getVersion(),
            waiting.stream().map(one -> new ExpensePlanResponse.Waiting(one.month().toString(), one.dueOn(), one.dueOn().isBefore(today))).toList());
    }

    private static CompanyExpenseResponse response(CompanyExpense one) {
        return new CompanyExpenseResponse(one.getExpenseId(), one.getProjectId(), one.getExpenseNumber(), one.getStatus(), one.getSpentOn(),
            one.getCategory(), one.getAmount(), one.getMethod(), one.getPayee(), one.getNote(), one.getExpensePlanId(), monthText(one.getPlanMonth()),
            one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason());
    }
}
