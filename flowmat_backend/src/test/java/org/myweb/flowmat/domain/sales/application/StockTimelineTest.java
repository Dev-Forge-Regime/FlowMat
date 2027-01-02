package org.myweb.flowmat.domain.sales.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse.Move;
import org.myweb.flowmat.domain.sales.api.dto.response.ProjectedStockResponse.Window;
import org.myweb.flowmat.domain.sales.application.StockTimeline.Shelf;

/** Stock walked day by day with LOTs that expire (docs/architecture/adr/ADR-114-projected-stock.md decisions 6 and 10). */
class StockTimelineTest {
    private static final LocalDate TODAY = LocalDate.of(2041, 3, 1);

    @Test
    void whatLeavesTakesTheFirstToExpireAndTheRestGoesTheDayAfter() {
        // 6 expire at the end of day 3; 4 leave on day 2 and take them first, so 2 are lost on day 4.
        StockTimeline stock = new StockTimeline(TODAY, List.of(shelf("late", null, 5), shelf("soon", 3, 6)), List.of(move(2, -4)));
        StockTimeline.Walk walk = stock.walk();
        assertThat(walk.moves()).extracting(Move::kind).containsExactly("order", "expiry");
        Move gone = walk.moves().get(1);
        assertThat(gone.number()).isEqualTo("soon");
        assertThat(gone.date()).isEqualTo(day(4));
        assertThat(gone.documentDate()).isEqualTo(day(3));
        assertThat(gone.quantity()).isEqualByComparingTo("-2");
        assertThat(gone.balance()).isEqualByComparingTo("5");
        assertThat(walk.shortOn()).isNull();
    }

    @Test
    void expiringStockCanLeaveUntilItsLastDay() {
        StockTimeline stock = new StockTimeline(TODAY, List.of(shelf("soon", 3, 10)), List.of(move(9, 20)));
        assertThat(stock.windows(BigDecimal.valueOf(10))).containsExactly(new Window(TODAY, day(3)), new Window(day(9), null));
        assertThat(stock.windows(BigDecimal.valueOf(11))).containsExactly(new Window(day(9), null));
        assertThat(stock.windows(BigDecimal.valueOf(21))).isEmpty();
    }

    @Test
    void aPromiseMayTakeOnlyWhatALaterNeedCannotUse() {
        // The later 5 need the stock that lasts; the 4 that expire before are free to go today, a fifth is not.
        StockTimeline stock = new StockTimeline(TODAY, List.of(shelf("soon", 3, 4), shelf("late", null, 5)), List.of(move(6, -5)));
        assertThat(stock.windows(BigDecimal.valueOf(4))).containsExactly(new Window(TODAY, day(3)));
        assertThat(stock.windows(BigDecimal.valueOf(5))).isEmpty();
    }

    @Test
    void anArrivalFirstCoversWhatLeftWithoutStock() {
        StockTimeline stock = new StockTimeline(TODAY, List.of(shelf("soon", 1, 1)), List.of(move(0, -3), move(5, 6), move(7, -4)));
        StockTimeline.Walk walk = stock.walk();
        assertThat(walk.moves()).extracting(move -> move.balance().intValue()).containsExactly(-2, 4, 0);
        assertThat(walk.shortOn()).isEqualTo(TODAY);
    }

    private static LocalDate day(int after) {
        return TODAY.plusDays(after);
    }

    private static Shelf shelf(String lot, Integer expiresAfter, int quantity) {
        return new Shelf(lot, lot, expiresAfter == null ? null : day(expiresAfter), BigDecimal.valueOf(quantity));
    }

    private static Move move(int after, int quantity) {
        return new Move(quantity < 0 ? "order" : "purchase", "d", "N-1", null, day(after), day(after), BigDecimal.valueOf(quantity), null);
    }
}
