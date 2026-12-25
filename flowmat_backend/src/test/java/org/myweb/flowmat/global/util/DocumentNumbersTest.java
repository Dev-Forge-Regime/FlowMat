package org.myweb.flowmat.global.util;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;
import org.junit.jupiter.api.Test;

class DocumentNumbersTest {

    @Test
    void theDigitsAtTheEndCountAsANumber() {
        assertThat(sorted("SO-10000", "SO-9999", "SO-0002", "SO-30000", "SO-0010")).containsExactly("SO-0002", "SO-0010", "SO-9999", "SO-10000", "SO-30000");
        assertThat(sorted("SO-" + "9".repeat(40), "SO-1" + "0".repeat(40))).containsExactly("SO-" + "9".repeat(40), "SO-1" + "0".repeat(40));
    }

    @Test
    void anotherKindOrdersByItsText() {
        assertThat(sorted("PAY-0001", "INV-10000", "INV-9999", "", "draft", "0007")).containsExactly("", "0007", "INV-9999", "INV-10000", "PAY-0001", "draft");
        // The same number written two ways still has one order.
        assertThat(sorted("SO-1", "SO-0001")).containsExactly("SO-0001", "SO-1");
    }

    /** Text and number comparisons mixed must not go round in a circle, or sorting fails. */
    @Test
    void theOrderIsTheSameWhateverItStartsFrom() {
        List<String> numbers = new ArrayList<>(List.of("a9", "a10", "a1x", "a", "a1", "a1x2", "10", "9", "x", "a01"));
        List<String> expected = numbers.stream().sorted(DocumentNumbers.ORDER).toList();
        Random random = new Random(7);
        for (int i = 0; i < 200; i++) {
            Collections.shuffle(numbers, random);
            assertThat(numbers.stream().sorted(DocumentNumbers.ORDER).toList()).isEqualTo(expected);
        }
    }

    private static List<String> sorted(String... numbers) {
        return List.of(numbers).stream().sorted(DocumentNumbers.ORDER).toList();
    }
}
