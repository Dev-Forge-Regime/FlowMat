package org.myweb.flowmat.domain.billing.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.billing.api.dto.response.TradeDocumentsResponse;
import org.myweb.flowmat.domain.billing.api.dto.response.TradeStatusResponse;
import org.myweb.flowmat.domain.billing.repository.TradeStatusRepository.Traded;
import org.myweb.flowmat.domain.billing.repository.TradeStatusRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** What was sold and bought, by partner and item, beside an earlier period (docs/architecture/adr/ADR-121-trade-status.md); read only. */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
public class TradeStatusService {
    private static final int MAX_YEARS = 10;
    private static final int MAX_YEAR = 9999;
    /** The earlier period of the longest one, and its year before, are still days the database keeps. */
    private static final int MIN_YEAR = 100;
    private static final int DOCUMENTS = 200;

    private final TradeStatusRepository trades;
    private final ReturnedQuantities returned;
    private final ProjectAccess access;

    /** @param by partner, item or partner_item; @param beside before (the default) or year */
    public TradeStatusResponse status(String projectId, String side, LocalDate from, LocalDate to, String by, String beside) {
        String project = readable(projectId);
        boolean sales = sales(side);
        TradePeriod period = period(from, to);
        String grouping = oneOf(by, "by", "partner", "item", "partner_item");
        TradePeriod earlier = "year".equals(oneOf(beside == null || beside.isBlank() ? "before" : beside, "beside", "before", "year"))
            ? period.yearBefore() : period.before();
        Map<List<String>, Sum> rows = new LinkedHashMap<>();
        List<ReturnedQuantities.Change> sentBack = sales ? List.of() : returned.changes(project);
        // The earlier period first, so that the later one's names stay.
        traded(project, sales, earlier, sentBack).forEach(one -> row(rows, one, grouping).addEarlier(one));
        traded(project, sales, period, sentBack).forEach(one -> row(rows, one, grouping).add(one));
        return new TradeStatusResponse(period.from(), period.to(), earlier.from(), earlier.to(), total(rows, false), total(rows, true),
            rows.values().stream().map(one -> one.shown(grouping))
                .sorted(Comparator.comparing(TradeStatusResponse.Row::supplyAmount).reversed()
                    .thenComparing(Comparator.comparing(TradeStatusResponse.Row::earlierSupplyAmount).reversed())
                    .thenComparing(one -> one.partnerName() == null ? "" : one.partnerName())
                    .thenComparing(one -> one.itemCode() == null ? "" : one.itemCode()))
                .toList());
    }

    public TradeDocumentsResponse documents(String projectId, String side, LocalDate from, LocalDate to, String partnerId, String itemId,
                                            String unitCode) {
        String project = readable(projectId);
        boolean sales = sales(side);
        TradePeriod period = period(from, to);
        String partner = trimToNull(partnerId);
        String item = trimToNull(itemId);
        String unit = trimToNull(unitCode);
        List<TradeStatusRepository.Document> found = sales
            ? trades.soldDocuments(project, period.from(), period.to(), partner, item, unit, DOCUMENTS + 1)
            : trades.boughtDocuments(project, period.from(), period.to(), partner, item, unit, DOCUMENTS + 1);
        Map<String, BigDecimal> sentBack = sales || item == null ? Map.of() : returned.changes(project).stream()
            .filter(one -> item.equals(one.itemId()) && Objects.equals(unit, trimToNull(one.unitCode())))
            .collect(Collectors.toMap(ReturnedQuantities.Change::creditNoteId, ReturnedQuantities.Change::quantity, BigDecimal::add));
        return new TradeDocumentsResponse(found.stream().limit(DOCUMENTS).map(one -> new TradeDocumentsResponse.Document(one.getKind(),
            one.getInvoiceId(), one.getNumber(), one.getIssueDate(), one.getPartnerName(), item == null ? null
                : one.getQuantity().add(sentBack.getOrDefault(one.getDocumentId(), BigDecimal.ZERO)),
            one.getSupplyAmount())).toList(), found.size() > DOCUMENTS);
    }

    private List<Traded> traded(String project, boolean sales, TradePeriod period, List<ReturnedQuantities.Change> sentBack) {
        List<Traded> found = new ArrayList<>(sales ? trades.sold(project, period.from(), period.to())
            : trades.bought(project, period.from(), period.to()));
        sentBack.stream().filter(one -> !one.lastOn().isBefore(period.from()) && !one.lastOn().isAfter(period.to())).forEach(found::add);
        return found.stream().sorted(Comparator.comparing(Traded::getLastOn)).toList();
    }

    private static Sum row(Map<List<String>, Sum> rows, Traded one, String by) {
        String unit = one.getUnitCode() == null ? "" : one.getUnitCode();
        List<String> key = switch (by) {
            case "partner" -> List.of(one.getPartnerId());
            case "item" -> List.of(one.getItemId(), unit);
            default -> List.of(one.getPartnerId(), one.getItemId(), unit);
        };
        return rows.computeIfAbsent(key, k -> new Sum());
    }

    private static BigDecimal total(Map<List<String>, Sum> rows, boolean earlier) {
        return rows.values().stream().map(one -> earlier ? one.earlierSupply : one.supply).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private static boolean sales(String side) {
        return "sales".equals(oneOf(side, "side", "sales", "purchase"));
    }

    private static TradePeriod period(LocalDate from, LocalDate to) {
        if (from == null || to == null || from.getYear() < MIN_YEAR || to.getYear() > MAX_YEAR || from.isAfter(to)
            || from.plusYears(MAX_YEARS).isBefore(to)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "Give a period of at most " + MAX_YEARS + " years, from its first day to its last.");
        }
        return new TradePeriod(from, to);
    }

    private static String oneOf(String value, String field, String... allowed) {
        String typed = trimToNull(value);
        if (typed == null || !List.of(allowed).contains(typed)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, field + " is one of " + String.join(", ", allowed) + ".");
        }
        return typed;
    }

    private String readable(String projectId) {
        String project = trimToNull(projectId);
        if (project == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "projectId is required.");
        }
        access.requireProjectReadAccess(project);
        return project;
    }

    private static String trimToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    /** One row being added up; the names of the latest document are kept. */
    private static final class Sum {
        private Traded latest;
        private BigDecimal quantity = BigDecimal.ZERO;
        private BigDecimal supply = BigDecimal.ZERO;
        private BigDecimal earlierQuantity = BigDecimal.ZERO;
        private BigDecimal earlierSupply = BigDecimal.ZERO;

        private void add(Traded one) {
            latest = one;
            quantity = quantity.add(one.getQuantity());
            supply = supply.add(one.getSupplyAmount());
        }

        private void addEarlier(Traded one) {
            latest = one;
            earlierQuantity = earlierQuantity.add(one.getQuantity());
            earlierSupply = earlierSupply.add(one.getSupplyAmount());
        }

        private TradeStatusResponse.Row shown(String by) {
            boolean partner = !"item".equals(by);
            boolean item = !"partner".equals(by);
            return new TradeStatusResponse.Row(partner ? latest.getPartnerId() : null, partner ? latest.getPartnerName() : null,
                item ? latest.getItemId() : null, item ? latest.getItemCode() : null, item ? latest.getItemName() : null,
                item ? latest.getUnitCode() : null, item ? quantity : null, supply, item ? earlierQuantity : null, earlierSupply);
        }
    }
}
