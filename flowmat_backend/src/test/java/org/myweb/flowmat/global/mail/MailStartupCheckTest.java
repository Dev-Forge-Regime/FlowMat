package org.myweb.flowmat.global.mail;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import jakarta.mail.AuthenticationFailedException;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import java.net.ConnectException;
import java.util.Properties;
import org.junit.jupiter.api.Test;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSenderImpl;

/**
 * The operator learns at start-up whether mail works, and can send a test mail, without any setting in the output
 * (docs/operations/pilot-rehearsal-2026-12-12.md §3, 2).
 */
class MailStartupCheckTest {
    private static final String MARKER = "PRIVATE_SMTP_SETTING_MARKER";
    private final JavaMailSenderImpl smtp = mock(JavaMailSenderImpl.class);

    private MailService service(String from) {
        MailService service = new MailService(smtp);
        service.configureSender(from, "");
        return service;
    }

    @Test
    void aWorkingServerSaysOk() throws Exception {
        assertEquals(MailStartupCheck.OK, new MailStartupCheck(smtp, service("noreply@pilot.example"), true).check());
        verify(smtp).testConnection();
    }

    @Test
    void aRefusedLoginSaysFailedWithTheTypeButNoSetting() throws Exception {
        doThrow(new AuthenticationFailedException("535 bad login for " + MARKER)).when(smtp).testConnection();
        String line = new MailStartupCheck(smtp, service("noreply@pilot.example"), true).check();
        assertTrue(line.startsWith("Mail check FAILED"), line);
        assertTrue(line.contains("AuthenticationFailedException"), line);
        assertFalse(line.contains(MARKER), line);
        assertFalse(line.contains("pilot.example"), line);
    }

    @Test
    void noSenderSaysNotConfiguredAndDialsNothing() {
        assertEquals(MailStartupCheck.NOT_CONFIGURED, new MailStartupCheck(smtp, service(""), true).check());
        verifyNoInteractions(smtp);
    }

    @Test
    void theTestMailSaysWhetherItWentByTypeOnly() {
        when(smtp.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        assertEquals(MailTestResult.sent(), service("noreply@pilot.example").sendTestMail("admin@pilot.example"));

        doThrow(new MailSendException("Mail server connection failed " + MARKER, new ConnectException(MARKER)))
            .when(smtp).send(any(MimeMessage.class));
        MailTestResult failed = service("noreply@pilot.example").sendTestMail("admin@pilot.example");
        assertEquals("FAILED", failed.status());
        assertEquals("MailSendException < ConnectException", failed.failure());

        assertEquals(MailTestResult.notConfigured(), service("").sendTestMail("admin@pilot.example"));
    }
}
