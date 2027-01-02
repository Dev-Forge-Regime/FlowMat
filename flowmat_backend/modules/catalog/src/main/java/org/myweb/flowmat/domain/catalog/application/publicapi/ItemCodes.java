package org.myweb.flowmat.domain.catalog.application.publicapi;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.StorableText;

/** Finds the item a row of a sheet names by its code (docs/architecture/adr/ADR-127-price-sheets.md decision 4). */
public final class ItemCodes {
    private static final int MAX_TYPED = 200;

    private final Map<String, List<CatalogItemView>> byCode;

    public ItemCodes(List<CatalogItemView> items) {
        byCode = items.stream().filter(one -> one.itemCode() != null).collect(Collectors.groupingBy(one -> key(one.itemCode())));
    }

    /** The item with the code; its name is only asked where several have it, so a name written another way does not matter. */
    public CatalogItemView find(String code, String name) {
        StorableText.require(code, "itemCode");
        StorableText.require(name, "itemName");
        if (code == null || code.isBlank()) {
            throw bad("Give the item code.");
        }
        List<CatalogItemView> found = code.length() > MAX_TYPED ? List.of() : byCode.getOrDefault(key(code), List.of());
        if (found.isEmpty()) {
            throw bad("No item has the code " + (code.length() > MAX_TYPED ? code.substring(0, MAX_TYPED) : code.trim()) + ".");
        }
        if (found.size() == 1) {
            return found.get(0);
        }
        List<CatalogItemView> named = name == null ? List.of() : found.stream().filter(one -> name.trim().equals(one.itemName())).toList();
        if (named.size() != 1) {
            throw bad(found.size() + " items have the code " + code.trim() + "; give the name of one of them as it is here.");
        }
        return named.get(0);
    }

    private static String key(String value) {
        return value.trim().toLowerCase(Locale.ROOT);
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
