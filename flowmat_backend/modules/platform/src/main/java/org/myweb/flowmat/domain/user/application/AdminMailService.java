package org.myweb.flowmat.domain.user.application;

import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.user.domain.entity.User;
import org.myweb.flowmat.domain.user.repository.UserRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.mail.MailService;
import org.myweb.flowmat.global.mail.MailTestResult;
import org.myweb.flowmat.global.rbac.PermissionService;
import org.springframework.stereotype.Service;

/**
 * A test mail for operators (docs/operations/pilot-deployment.md §4). Behind the existing system permission
 * {@code user:manage}, and only to the caller's own account address, so it cannot send mail to anyone else.
 */
@Service
@RequiredArgsConstructor
public class AdminMailService {

    private final AdminAccessService adminAccessService;
    private final PermissionService permissionService;
    private final UserRepository userRepository;
    private final MailService mailService;

    public MailTestResult sendTestMailToSelf() {
        adminAccessService.requireAdmin();
        String email = userRepository.findByUserId(permissionService.requireCurrentUserId())
            .map(User::getUserEmail)
            .filter(address -> !address.isBlank())
            .orElseThrow(() -> new BusinessException(ErrorCode.BAD_REQUEST, "Your account has no email address."));
        return mailService.sendTestMail(email);
    }
}
