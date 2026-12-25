package org.myweb.flowmat.global.util;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.function.Function;

/** Asks for ids a batch at a time: PostgreSQL takes no more than 65,535 parameters in one statement. */
public final class InBatches {
    public static final int SIZE = 1000;

    private InBatches() {
    }

    /** What {@code read} answers for each batch of {@code ids}, together; nothing is asked when there are no ids. */
    public static <T> List<T> of(Collection<String> ids, Function<List<String>, ? extends Iterable<T>> read) {
        List<String> all = List.copyOf(ids);
        List<T> found = new ArrayList<>();
        for (int from = 0; from < all.size(); from += SIZE) {
            read.apply(all.subList(from, Math.min(from + SIZE, all.size()))).forEach(found::add);
        }
        return found;
    }
}
