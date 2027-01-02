package org.myweb.flowmat.domain.project.application;

import java.sql.Connection;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.project.application.publicapi.ErpMoves;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectCalendarQuery;
import org.myweb.flowmat.domain.project.domain.entity.ProjectProductMove;
import org.myweb.flowmat.domain.project.repository.ProjectProductMoveRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * The lock and the mark every ERP write passes (docs/architecture/adr/ADR-124-erp-moved-mark.md decisions 2 and 3).
 *
 * <p>The lock is tried, not waited for: a write that waited could go on with records it had read before the return put others in
 * their place. For the same reason a transaction that began before the mark was lifted is refused too. The lock and the mark are
 * two statements on purpose: one statement would read the mark as it was before the lock was taken.
 */
@Component
@RequiredArgsConstructor
class ErpWriteGate implements ErpMoves {
    static final String ERP = "erp";
    /** The lock's key is this and the project id, through hashtextextended(key, 0): a contract with the migration tools. */
    static final String KEY = "product-move|" + ERP + "|";

    private final JdbcTemplate jdbc;
    private final ProjectProductMoveRepository moves;
    private final ProjectCalendarQuery calendar;

    private record Mark(OffsetDateTime movedAt, boolean here, boolean justReturned) {
    }

    @Override
    public void requireErpHere(String projectId) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("An ERP write needs a transaction.");
        }
        Opened opened = (Opened) TransactionSynchronizationManager.getResource(Opened.KEY);
        if (opened != null && opened.projects.contains(projectId)) {
            return;
        }
        Integer isolation = TransactionSynchronizationManager.getCurrentTransactionIsolationLevel();
        if (isolation != null && isolation != Connection.TRANSACTION_READ_COMMITTED) {
            throw new IllegalStateException("An ERP write runs READ COMMITTED; a fixed snapshot would not see the mark.");
        }
        if (!Boolean.TRUE.equals(jdbc.queryForObject("select pg_try_advisory_xact_lock_shared(hashtextextended(?, 0))", Boolean.class,
            KEY + projectId))) {
            throw new BusinessException(ErrorCode.CONFLICT, "이 프로젝트의 ERP를 옮기는 작업을 하고 있습니다. 잠시 뒤에 다시 해 주세요.");
        }
        List<Mark> marks = jdbc.query("select moved_at, returned_at is not null, returned_at >= now() from project_product_move "
            + "where project_id = ? and product = '" + ERP + "'", (row, number) ->
            new Mark(row.getObject(1, OffsetDateTime.class), row.getBoolean(2), row.getBoolean(3)), projectId);
        for (Mark mark : marks) {
            if (!mark.here()) {
                throw new BusinessException(ErrorCode.CONFLICT, movedMessage(projectId, mark.movedAt()));
            }
            if (mark.justReturned()) {
                throw new BusinessException(ErrorCode.CONFLICT, "이 프로젝트의 ERP가 방금 FlowMat으로 돌아왔습니다. 다시 해 주세요.");
            }
        }
        if (opened == null) {
            opened = new Opened();
            opened.resume();
            TransactionSynchronizationManager.registerSynchronization(opened);
        }
        opened.projects.add(projectId);
    }

    private String movedMessage(String projectId, OffsetDateTime movedAt) {
        var day = calendar.date(projectId, movedAt.toInstant());
        return "이 프로젝트의 ERP는 " + day.getYear() + "년 " + day.getMonthValue() + "월 " + day.getDayOfMonth()
            + "일에 새 ERP로 옮겼습니다. 여기 있는 기록은 옛것이라 볼 수만 있습니다. 새 ERP에서 해 주세요.";
    }

    @Override
    public Set<String> movedProjects() {
        return moves.findAllByProductAndReturnedAtIsNull(ERP).stream().map(ProjectProductMove::getProjectId)
            .collect(Collectors.toUnmodifiableSet());
    }

    /** As {@link #movedProjects} not being empty, without Hibernate, so that {@link ErpWriteNet} can ask in the middle of a write. */
    boolean anyMoved() {
        return Boolean.TRUE.equals(jdbc.queryForObject("select exists (select 1 from project_product_move where product = '" + ERP
            + "' and returned_at is null)", Boolean.class));
    }

    @Override
    public boolean checkedInThisTransaction() {
        return passed();
    }

    /** As {@link #checkedInThisTransaction}, for {@link ErpWriteNet}, which runs before there is a bean to ask. */
    static boolean passed() {
        return TransactionSynchronizationManager.hasResource(Opened.KEY);
    }

    /** The projects the current transaction holds the lock of; put aside while another transaction runs inside it. */
    private static final class Opened implements TransactionSynchronization {
        private static final Object KEY = Opened.class;
        private final Set<String> projects = new HashSet<>();

        @Override
        public void suspend() {
            TransactionSynchronizationManager.unbindResource(KEY);
        }

        @Override
        public void resume() {
            TransactionSynchronizationManager.bindResource(KEY, this);
        }

        @Override
        public void afterCompletion(int status) {
            TransactionSynchronizationManager.unbindResourceIfPossible(KEY);
        }
    }
}
