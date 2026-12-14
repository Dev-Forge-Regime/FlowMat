package org.myweb.flowmat.domain.user.api.admin;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.user.application.AdminMailService;
import org.myweb.flowmat.global.mail.MailTestResult;
import org.myweb.flowmat.global.response.ApiResponse;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
@RequestMapping("/admin/mail")
public class AdminMailController {

    private final AdminMailService adminMailService;

    /** Sends a test mail to the caller's own address now and says whether it went (no host, login or address). */
    @PostMapping("/test")
    public ApiResponse<MailTestResult> sendTestMail() {
        return ApiResponse.ok(adminMailService.sendTestMailToSelf());
    }
}
