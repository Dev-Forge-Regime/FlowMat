package org.myweb.flowmat.global.config;

import io.swagger.v3.core.jackson.TypeNameResolver;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The names the OpenAPI document gives schemas (docs/api/README.md). A nested type is named with the types around it
 * ({@code SalesInvoiceResponse.Line} is {@code SalesInvoiceResponseLine}): by its simple name alone, the many {@code Line} and
 * {@code Row} records fell into one schema that showed only one of them. Which classes each name was given to is kept, so a
 * test can refuse a name that stands for two.
 */
public class SchemaNames extends TypeNameResolver {

    private final Map<String, Set<String>> given = new ConcurrentHashMap<>();

    @Override
    protected String getNameOfClass(Class<?> type) {
        StringBuilder name = new StringBuilder(super.getNameOfClass(type));
        for (Class<?> outer = type.getEnclosingClass(); outer != null; outer = outer.getEnclosingClass()) {
            name.insert(0, outer.getSimpleName());
        }
        given.computeIfAbsent(name.toString(), unused -> ConcurrentHashMap.newKeySet()).add(type.getName());
        return name.toString();
    }

    /** By name, the classes it was given to, for the names asked so far. */
    public Map<String, Set<String>> given() {
        return new TreeMap<>(given);
    }
}
