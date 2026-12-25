package org.myweb.flowmat.global.paging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.OffsetDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.exception.BusinessException;

class KeysetCursorTest {

    private static final OffsetDateTime AT = OffsetDateTime.parse("2026-12-25T01:02:03.456789Z");

    @Test
    void aCursorComesBackAsItWasGiven() {
        KeysetCursor cursor = new KeysetCursor(AT, "id|with-a-bar");
        assertThat(KeysetCursor.decode(cursor.encode())).isEqualTo(cursor);
        assertThat(KeysetCursor.decode(null)).isNull();
        assertThat(KeysetCursor.decode(" ")).isNull();
    }

    @Test
    void whatThisServerDidNotGiveIsRefused() {
        for (String bad : List.of("not a cursor", "bm8tYmFy", "eHxpZA", "MjAyNi0xMi0yNVQwMDowMDowMFp8")) {
            assertThatThrownBy(() -> KeysetCursor.decode(bad)).as(bad).isInstanceOf(BusinessException.class);
        }
        // Well formed, but nothing the database could look for.
        for (KeysetCursor made : List.of(new KeysetCursor(AT.withYear(999_999), "id"), new KeysetCursor(AT.withYear(-5), "id"),
            new KeysetCursor(AT, "a\u0000b"), new KeysetCursor(AT, "x".repeat(101)))) {
            assertThatThrownBy(() -> KeysetCursor.decode(made.encode())).as(made.toString()).isInstanceOf(BusinessException.class);
        }
        assertThat(KeysetCursor.limit(null)).isEqualTo(100);
        assertThat(KeysetCursor.limit(500)).isEqualTo(500);
        assertThatThrownBy(() -> KeysetCursor.limit(0)).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> KeysetCursor.limit(501)).isInstanceOf(BusinessException.class);
    }

    @Test
    void theRowReadBeyondThePageOnlyTellsThatThereIsMore() {
        KeysetCursor.Page<String> more = KeysetCursor.page(List.of("c", "b", "a"), 2, id -> new KeysetCursor(AT, id));
        assertThat(more.rows()).containsExactly("c", "b");
        assertThat(KeysetCursor.decode(more.nextCursor()).id()).isEqualTo("b");
        KeysetCursor.Page<String> end = KeysetCursor.page(List.of("b", "a"), 2, id -> new KeysetCursor(AT, id));
        assertThat(end.rows()).containsExactly("b", "a");
        assertThat(end.nextCursor()).isNull();
    }
}
