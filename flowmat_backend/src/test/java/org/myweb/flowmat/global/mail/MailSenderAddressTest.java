package org.myweb.flowmat.global.mail;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import java.util.Properties;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mail.javamail.JavaMailSender;

/**
 * The sender address (docs/operations/pilot-rehearsal-2026-12-12.md): APP_MAIL_FROM when it is set, else the SMTP login
 * name as before. An SMTP login such as "apikey" is not an address, and the mail server refuses it as the sender.
 */
class MailSenderAddressTest {
    @Test
    void theSetSenderWinsAndAnEmptyOneFallsBackToTheLoginName() throws Exception {
        assertEquals("noreply@pilot.example", sent(" noreply@pilot.example ", "apikey"));
        assertEquals("pilot@example.com", sent("", "pilot@example.com"));
    }

    private static String sent(String from, String username) throws Exception {
        JavaMailSender sender = mock(JavaMailSender.class);
        when(sender.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        MailService service = new MailService(sender);
        service.configureSender(from, username);
        service.sendEmailVerificationCode("person@example.com", "123456");
        ArgumentCaptor<MimeMessage> message = ArgumentCaptor.forClass(MimeMessage.class);
        verify(sender).send(message.capture());
        return message.getValue().getFrom()[0].toString();
    }
}
