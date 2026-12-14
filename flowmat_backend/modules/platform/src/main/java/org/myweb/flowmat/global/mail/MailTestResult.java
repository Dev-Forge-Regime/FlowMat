package org.myweb.flowmat.global.mail;

/**
 * The outcome of a test mail. {@code status} is SENT, NOT_CONFIGURED or FAILED; {@code failure} names the exception
 * types only (for example "AuthenticationFailedException"), never a message, host, login or address.
 */
public record MailTestResult(String status, String failure) {

    public static MailTestResult sent() {
        return new MailTestResult("SENT", null);
    }

    public static MailTestResult notConfigured() {
        return new MailTestResult("NOT_CONFIGURED", null);
    }

    public static MailTestResult failed(String failure) {
        return new MailTestResult("FAILED", failure);
    }
}
