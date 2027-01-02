package org.myweb.flowmat.domain.partner.application.publicapi;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.util.StorableText;

/**
 * Finds the partner a row of a sheet names: by code, else by business number, else by name
 * (docs/architecture/adr/ADR-126-opening-balances.md decision 4).
 */
public final class PartnerNames {
    private static final int MAX_TYPED = 200;

    private final Map<String, PartnerKey> byCode;
    private final Map<String, PartnerKey> byName;
    private final Map<String, List<PartnerKey>> byNumber;

    public PartnerNames(List<PartnerKey> keys) {
        byCode = index(keys, PartnerKey::partnerCode);
        byName = index(keys, PartnerKey::partnerName);
        byNumber = keys.stream().filter(one -> one.businessNumber() != null).collect(Collectors.groupingBy(PartnerKey::businessNumber));
    }

    /** The partner, or why none is meant. A blank counts as not given. */
    public PartnerKey find(String typedCode, String typedNumber, String typedName) {
        String code = typed(typedCode);
        String number = typed(typedNumber);
        String name = typed(typedName);
        if (code == null && number == null && name == null) {
            throw bad("Give the partner's code, business number or name.");
        }
        PartnerKey named = name == null ? null : byName.get(key(name));
        PartnerKey found = code == null ? null : byCode.get(key(code));
        if (found == null && number != null) {
            List<PartnerKey> holders = byNumber.getOrDefault(number.replaceAll("\\D", ""), List.of());
            if (holders.size() > 1 && !holders.contains(named)) {
                throw bad("More than one partner has business number " + number + "; give its code or its name.");
            }
            found = holders.isEmpty() ? null : holders.size() == 1 ? holders.get(0) : named;
        }
        if (found == null) {
            found = named;
        }
        if (found == null) {
            throw bad("No partner is called " + (name != null ? name : code != null ? code : number) + "; add it in Partners first.");
        }
        return found;
    }

    private static Map<String, PartnerKey> index(List<PartnerKey> keys, Function<PartnerKey, String> by) {
        Map<String, PartnerKey> found = new HashMap<>();
        for (PartnerKey one : keys) {
            if (by.apply(one) != null) {
                found.put(key(by.apply(one)), one);
            }
        }
        return found;
    }

    private static String key(String value) {
        return value.trim().toLowerCase(Locale.ROOT);
    }

    private static String typed(String value) {
        StorableText.require(value, "partner");
        if (value == null || value.isBlank()) {
            return null;
        }
        if (value.trim().length() > MAX_TYPED) {
            throw bad("No partner has a name that long.");
        }
        return value.trim();
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
