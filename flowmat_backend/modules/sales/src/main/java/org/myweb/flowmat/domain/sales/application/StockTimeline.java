package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse.Move;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse.Window;

/**
 * An item's stock walked day by day (docs/architecture/adr/ADR-114-projected-stock.md decisions 5, 6 and 10). Each day what expired the
 * day before goes first, then what arrives comes in, then what leaves takes the stock that expires first, as shipping picks it.
 */
final class StockTimeline {
    static final String EXPIRY = "expiry";

    /** Stock on the shelf; {@code expiresOn} is the last day it can leave, null when it does not expire. */
    record Shelf(String lotId, String lotNo, LocalDate expiresOn, BigDecimal quantity) {
    }

    /** {@code moves} carry their balances, with what expired between them; {@code endOfDay} has every day something changes. */
    record Walk(List<Move> moves, TreeMap<LocalDate, BigDecimal> endOfDay) {
        LocalDate shortOn() {
            return endOfDay.entrySet().stream().filter(day -> day.getValue().signum() < 0).map(Map.Entry::getKey).findFirst().orElse(null);
        }
    }

    private final LocalDate today;
    private final List<Shelf> shelf;
    private final TreeMap<LocalDate, List<Move>> byDay = new TreeMap<>();

    /** {@code dated} is in no order between days; within a day it is kept, arrivals before departures. */
    StockTimeline(LocalDate today, Collection<Shelf> shelf, Collection<Move> dated) {
        this.today = today;
        this.shelf = shelf.stream()
            .sorted(Comparator.comparing(Shelf::expiresOn, Comparator.nullsLast(Comparator.naturalOrder())))
            .toList();
        byDay.put(today, new ArrayList<>());
        for (Shelf one : this.shelf) {
            if (one.expiresOn() != null) {
                byDay.computeIfAbsent(one.expiresOn().plusDays(1), day -> new ArrayList<>());
            }
        }
        dated.forEach(move -> byDay.computeIfAbsent(move.date(), day -> new ArrayList<>()).add(move));
    }

    Walk walk() {
        return walk(null, BigDecimal.ZERO);
    }

    /**
     * Every stretch of days on which the quantity can leave so that no day from then on ends below 0: taking it leaves nothing that
     * leaves later short. Only a day something changes can open or close one.
     */
    List<Window> windows(BigDecimal quantity) {
        List<Window> found = new ArrayList<>();
        LocalDate from = null;
        for (LocalDate day : byDay.keySet()) {
            boolean can = walk(day, quantity).endOfDay().tailMap(day, true).values().stream().allMatch(left -> left.signum() >= 0);
            if (can && from == null) {
                from = day;
            } else if (!can && from != null) {
                found.add(new Window(from, day.minusDays(1)));
                from = null;
            }
        }
        if (from != null) {
            found.add(new Window(from, null));
        }
        return found;
    }

    private Walk walk(LocalDate extraOn, BigDecimal extra) {
        BigDecimal[] left = shelf.stream().map(Shelf::quantity).toArray(BigDecimal[]::new);
        BigDecimal balance = shelf.stream().map(Shelf::quantity).reduce(BigDecimal.ZERO, BigDecimal::add);
        // What left without stock to take it from; the next arrival goes to it first.
        BigDecimal owed = BigDecimal.ZERO;
        BigDecimal arrived = BigDecimal.ZERO;
        int first = 0;
        List<Move> moves = new ArrayList<>();
        TreeMap<LocalDate, BigDecimal> endOfDay = new TreeMap<>();
        for (Map.Entry<LocalDate, List<Move>> entry : byDay.entrySet()) {
            LocalDate day = entry.getKey();
            while (first < left.length && (left[first].signum() == 0 || expired(shelf.get(first), day))) {
                if (left[first].signum() > 0) {
                    Shelf gone = shelf.get(first);
                    balance = balance.subtract(left[first]);
                    moves.add(new Move(EXPIRY, gone.lotId(), gone.lotNo(), null, day, gone.expiresOn(), left[first].negate(), balance));
                    left[first] = BigDecimal.ZERO;
                }
                first++;
            }
            List<BigDecimal> changes = new ArrayList<>(entry.getValue().stream().map(Move::quantity).toList());
            if (day.equals(extraOn)) {
                changes.add(extra.negate());
            }
            for (int at = 0; at < changes.size(); at++) {
                BigDecimal change = changes.get(at);
                balance = balance.add(change);
                if (change.signum() > 0) {
                    BigDecimal paid = owed.min(change);
                    owed = owed.subtract(paid);
                    arrived = arrived.add(change).subtract(paid);
                } else {
                    BigDecimal need = change.negate();
                    for (int one = first; one < left.length && need.signum() > 0; one++) {
                        BigDecimal take = left[one].min(need);
                        left[one] = left[one].subtract(take);
                        need = need.subtract(take);
                    }
                    BigDecimal take = arrived.min(need);
                    arrived = arrived.subtract(take);
                    owed = owed.add(need).subtract(take);
                }
                if (at < entry.getValue().size()) {
                    Move move = entry.getValue().get(at);
                    moves.add(new Move(move.kind(), move.documentId(), move.number(), move.partnerName(), move.date(), move.documentDate(),
                        move.quantity(), balance));
                }
            }
            endOfDay.put(day, balance);
        }
        return new Walk(moves, endOfDay);
    }

    private static boolean expired(Shelf one, LocalDate day) {
        return one.expiresOn() != null && one.expiresOn().isBefore(day);
    }
}
