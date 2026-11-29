package org.myweb.flowmat.domain.partner.application.publicapi;

/**
 * Korean business registration numbers (사업자등록번호): ten digits, the last a check digit over the first nine with the
 * weights 1 3 7 1 3 7 1 3 5, plus the ninth digit times five, divided by ten (docs/architecture/adr/ADR-051-partner.md).
 */
public final class BusinessNumber {
    private static final int[] WEIGHTS = {1, 3, 7, 1, 3, 7, 1, 3, 5};

    private BusinessNumber() {
    }

    /** The ten digits of a number typed with or without hyphens and spaces; null when it is not ten digits. */
    public static String digits(String typed) {
        if (typed == null) {
            return null;
        }
        String digits = typed.replaceAll("[\\s-]", "");
        return digits.matches("[0-9]{10}") ? digits : null;
    }

    /** Whether ten digits end in their check digit. */
    public static boolean valid(String digits) {
        if (digits == null || !digits.matches("[0-9]{10}")) {
            return false;
        }
        int sum = 0;
        for (int i = 0; i < WEIGHTS.length; i++) {
            sum += (digits.charAt(i) - '0') * WEIGHTS[i];
        }
        sum += (digits.charAt(8) - '0') * 5 / 10;
        return (10 - sum % 10) % 10 == digits.charAt(9) - '0';
    }

    /** 123-45-67890. */
    public static String formatted(String digits) {
        return digits == null ? null : digits.substring(0, 3) + "-" + digits.substring(3, 5) + "-" + digits.substring(5);
    }
}
