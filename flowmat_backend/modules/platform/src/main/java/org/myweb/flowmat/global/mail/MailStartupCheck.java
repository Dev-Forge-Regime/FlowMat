package org.myweb.flowmat.global.mail;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.stereotype.Component;

/**
 * Checks the SMTP connection and login once the application is up, and says so in one line. Sign-up answers "code sent"
 * whatever happens to the mail (so it does not tell who has an account), so a wrong mail setting otherwise shows only
 * as a WARN per failed mail (docs/operations/pilot-rehearsal-2026-12-12.md §3, 2). The line never holds a host, login,
 * address or password. It runs on its own thread so a slow mail server does not hold up start-up.
 */
@Slf4j
@Component
public class MailStartupCheck {

    static final String OK = "Mail check: SMTP connection and login OK.";
    static final String NOT_CONFIGURED =
        "Mail check: mail is not configured (no sender). Sign-up codes and password resets will not be sent.";
    static final String FAILED_PREFIX = "Mail check FAILED: cannot connect or log in to the SMTP server (";
    static final String FAILED_SUFFIX = "). Sign-up codes will not arrive. Check MAIL_HOST, MAIL_PORT, MAIL_USERNAME,"
        + " MAIL_PASSWORD and APP_MAIL_FROM, then send a test mail (POST /api/admin/mail/test).";

    private final JavaMailSender mailSender;
    private final MailService mailService;
    private final boolean enabled;

    public MailStartupCheck(JavaMailSender mailSender, MailService mailService,
                            @Value("${app.mail.startup-check:true}") boolean enabled) {
        this.mailSender = mailSender;
        this.mailService = mailService;
        this.enabled = enabled;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        if (!enabled) {
            return;
        }
        Thread thread = new Thread(this::check, "mail-startup-check");
        thread.setDaemon(true);
        thread.start();
    }

    /** Runs the check on the caller's thread; returns the line it logged. */
    String check() {
        if (!mailService.isConfigured()) {
            log.warn(NOT_CONFIGURED);
            return NOT_CONFIGURED;
        }
        if (!(mailSender instanceof JavaMailSenderImpl smtp)) {
            return null;
        }
        try {
            smtp.testConnection();
            log.info(OK);
            return OK;
        } catch (Exception e) {
            String line = FAILED_PREFIX + MailFailures.describe(e) + FAILED_SUFFIX;
            log.error(line);
            return line;
        }
    }
}
